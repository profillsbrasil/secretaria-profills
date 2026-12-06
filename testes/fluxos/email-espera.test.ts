import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Conectores, OpcoesDosConectores } from "../../nucleo/conectores";
import { ESPERAS_APOS_FALHA_MS, type ContaEmailComEstado, type ErroOperacao, type Resultado } from "../../nucleo/dominio";
import { contaAssentada, esperar, montarBancada, type Bancada } from "../falsos/bancada";
import { gerarCertificado } from "../falsos/certificado";
import { iniciarImapFalso, type ImapFalso, type OpcoesDoImapFalso } from "../falsos/imap";

const PROFILLS = "vendedor@empresa.test";
const PESSOAL = "nome@pessoal.test";
const SENHA = "CANARIO-senha-espera-2x8";
const certificado = gerarCertificado();

setDefaultTimeout(30_000);

let bancada: Bancada;
const servidores: ImapFalso[] = [];

afterEach(async () => {
  await bancada.limpar();
  await Promise.all(servidores.splice(0).map((servidor) => servidor.parar()));
});

function ligar(opcoes: OpcoesDosConectores = {}): Conectores {
  return bancada.ligar(opcoes);
}

function nova(): Bancada {
  bancada = montarBancada({ caExtra: certificado.certificado });
  return bancada;
}

/** As duas contas têm a entrada vazia: a coleta e a leitura do corpo conversam com o servidor até o fim. */
async function imap(opcoes: Partial<OpcoesDoImapFalso> = {}): Promise<ImapFalso> {
  const vazia = () => [{ caminho: "INBOX", uidValidity: 1, mensagens: [] }];
  const servidor = await iniciarImapFalso({ seguranca: "tls", certificado, contas: { [PROFILLS]: SENHA, [PESSOAL]: SENHA }, caixas: { [PROFILLS]: vazia(), [PESSOAL]: vazia() }, ...opcoes });
  servidores.push(servidor);
  return servidor;
}

function conta(conectores: Conectores, id: string): ContaEmailComEstado {
  const achada = conectores.estado().email.contas.find((c) => c.id === id);
  if (achada === undefined) throw new Error(`não há conta ${id}`);
  return achada;
}

async function adicionar(conectores: Conectores, servidor: ImapFalso, endereco = PROFILLS, rotulo = "Profills"): Promise<ContaEmailComEstado> {
  const pedido = await conectores.email.adicionar({ rotulo, provedor: "outro", endereco, servidor: "127.0.0.1", porta: servidor.porta, seguranca: "tls", senha: SENHA });
  if (!pedido.ok) throw new Error(`adicionar falhou: ${pedido.erro.codigo}`);
  await esperar(conectores, (e) => e.email.contas.some((c) => c.id === pedido.dados.id && c.estado.fase !== "testando"), "fim do teste");
  await contaAssentada(conectores, pedido.dados.id);
  return conta(conectores, pedido.dados.id);
}

function erroDe<T>(resultado: Resultado<T>): ErroOperacao {
  if (resultado.ok) throw new Error(`esperava erro, veio ${JSON.stringify(resultado.dados)}`);
  return resultado.erro;
}

const minutosAte = (b: Bancada, instante: string | null | undefined) => (instante == null ? null : Math.round((Date.parse(instante) - Date.parse(b.ambiente.agora())) / 60_000));

describe("e-mail: espera do servidor que não responde", () => {
  test("a segunda tentativa não abre conexão e devolve a hora da próxima", async () => {
    const b = nova();
    const servidor = await imap();
    const conectores = ligar();
    await conectores.pronto;
    const { id } = await adicionar(conectores, servidor);
    servidor.trocarModo("fecha_na_saudacao");

    const primeira = await conectores.email.agir(id, "testar");
    // O servidor fora não muda a fase da conta: a espera aparece ao lado dela.
    expect(primeira.ok && primeira.dados.estado.fase).toBe("conectado");
    const proxima = conta(conectores, id).proximaTentativaEm;
    expect(minutosAte(b, proxima)).toBe(2);
    const conexoes = servidor.conexoes().length;

    const segunda = erroDe(await conectores.email.agir(id, "testar"));
    expect(segunda).toMatchObject({ codigo: "email_servidor_em_espera", proximaTentativaEm: proxima });
    expect(segunda.mensagem).toContain(proxima!);
    await conectores.email.agir(id, "desconectar");
    expect(erroDe(await conectores.email.agir(id, "conectar", { senha: SENHA }))).toMatchObject({ codigo: "email_servidor_em_espera", proximaTentativaEm: proxima });
    // Recusado antes de testar: a conta nem passa por testando.
    expect(conta(conectores, id).estado.fase).toBe("desconectado");
    expect(servidor.conexoes().length).toBe(conexoes);
  });

  test("a espera cresce 2, 15, 30 e 60 minutos, e o servidor que responde a apaga", async () => {
    const b = nova();
    const servidor = await imap();
    const conectores = ligar();
    await conectores.pronto;
    const { id } = await adicionar(conectores, servidor);
    servidor.trocarModo("fecha_na_saudacao");

    const esperas: (number | null)[] = [];
    for (let vez = 0; vez < 5; vez += 1) {
      await conectores.email.agir(id, "testar");
      const proxima = conta(conectores, id).proximaTentativaEm;
      esperas.push(minutosAte(b, proxima));
      b.avancar(Date.parse(proxima!) - Date.parse(b.ambiente.agora()));
    }
    expect(esperas).toEqual([...ESPERAS_APOS_FALHA_MS, 60 * 60_000].map((ms) => ms / 60_000));

    servidor.trocarModo("normal");
    expect(await conectores.email.agir(id, "testar")).toMatchObject({ ok: true, dados: { estado: { fase: "conectado" }, proximaTentativaEm: null } });
    // A contagem recomeça: a próxima falha espera 2 minutos de novo.
    servidor.trocarModo("fecha_na_saudacao");
    await conectores.email.agir(id, "testar");
    expect(minutosAte(b, conta(conectores, id).proximaTentativaEm)).toBe(2);
  });

  test("a espera sobrevive ao reinício, e o boot não abre conexão com o servidor em espera", async () => {
    const b = nova();
    const servidor = await imap();
    const primeiro = ligar();
    await primeiro.pronto;
    const { id } = await adicionar(primeiro, servidor);
    servidor.trocarModo("fecha_na_saudacao");
    await primeiro.email.agir(id, "testar");
    const proxima = conta(primeiro, id).proximaTentativaEm;
    expect(proxima).not.toBeNull();
    await primeiro.parar();
    const conexoes = servidor.conexoes().length;

    const segundo = b.ligar();
    await segundo.pronto;
    expect(conta(segundo, id)).toMatchObject({ estado: { fase: "conectado" }, proximaTentativaEm: proxima });
    expect(erroDe(await segundo.email.agir(id, "testar")).codigo).toBe("email_servidor_em_espera");
    expect(servidor.conexoes().length).toBe(conexoes);
  });

  test("a coleta e a leitura do corpo de conta em espera falham com a espera, sem abrir conexão", async () => {
    nova();
    const servidor = await imap();
    const conectores = ligar();
    await conectores.pronto;
    const { id } = await adicionar(conectores, servidor);
    servidor.trocarModo("fecha_na_saudacao");
    await conectores.email.agir(id, "testar");
    const conexoes = servidor.conexoes().length;

    const rodada = await conectores.sincronizar();
    const fonte = rodada.fontes.find((f) => f.fonte === "email");
    expect(fonte).toMatchObject({ situacao: "falhou", erro: { codigo: "email_servidor_em_espera" } });
    const corpo = await conectores.email.lerCorpo(id, { caminho: "INBOX", uidValidity: "1", uid: 1 });
    expect(erroDe(corpo)).toMatchObject({ codigo: "email_servidor_em_espera", proximaTentativaEm: conta(conectores, id).proximaTentativaEm });
    expect(servidor.conexoes().length).toBe(conexoes);
  });

  test("outro servidor não entra na espera, e o Conectar com outro servidor no formulário passa", async () => {
    const b = nova();
    const fora = await imap();
    const bom = await imap();
    const conectores = ligar();
    await conectores.pronto;
    const profills = await adicionar(conectores, fora);
    const pessoal = await adicionar(conectores, bom, PESSOAL, "Pessoal");
    fora.trocarModo("fecha_na_saudacao");
    await conectores.email.agir(profills.id, "testar");
    expect(minutosAte(b, conta(conectores, profills.id).proximaTentativaEm)).toBe(2);

    expect(conta(conectores, pessoal.id).proximaTentativaEm).toBeNull();
    expect(await conectores.email.agir(pessoal.id, "testar")).toMatchObject({ ok: true, dados: { proximaTentativaEm: null } });

    await conectores.email.agir(profills.id, "desconectar");
    const pedido = await conectores.email.agir(profills.id, "conectar", { senha: SENHA, porta: bom.porta });
    expect(pedido.ok && pedido.dados.estado.fase).toBe("testando");
    await esperar(conectores, (e) => e.email.contas.find((c) => c.id === profills.id)?.estado.fase === "conectado", "conectada no outro servidor");
    await contaAssentada(conectores, profills.id);
    expect(conta(conectores, profills.id).proximaTentativaEm).toBeNull();
  });

  test("conexão cortada pelo sinal de aborto não conta como falha", async () => {
    nova();
    const servidor = await imap();
    const conectores = ligar();
    await conectores.pronto;
    const { id } = await adicionar(conectores, servidor);
    servidor.trocarModo("mudo");
    const corpo = await conectores.email.lerCorpo(id, { caminho: "INBOX", uidValidity: "1", uid: 1 }, AbortSignal.timeout(300));
    expect(erroDe(corpo).codigo).toBe("email_prazo_da_leitura");
    expect(conta(conectores, id).proximaTentativaEm).toBeNull();
  });

  test("servidor que o DNS não acha não entra na espera: o pedido nunca chegou a ele", async () => {
    nova();
    const conectores = ligar();
    await conectores.pronto;
    const pedido = await conectores.email.adicionar({ rotulo: "Profills", provedor: "outro", endereco: PROFILLS, servidor: "naoexiste.invalid", porta: 993, seguranca: "tls", senha: SENHA });
    if (!pedido.ok) throw new Error(pedido.erro.codigo);
    await esperar(conectores, (e) => e.email.contas[0]?.estado.fase === "atencao", "atenção");
    expect(conta(conectores, pedido.dados.id)).toMatchObject({ estado: { problema: { codigo: "email_servidor_inacessivel" } }, proximaTentativaEm: null });
  });
});

describe("e-mail: uma conexão por vez a cada servidor", () => {
  test("duas contas no mesmo servidor nunca têm duas conexões abertas ao mesmo tempo", async () => {
    nova();
    const servidor = await imap();
    const conectores = ligar();
    await conectores.pronto;
    const profills = await adicionar(conectores, servidor);
    const pessoal = await adicionar(conectores, servidor, PESSOAL, "Pessoal");
    const local = { caminho: "INBOX", uidValidity: "1", uid: 1 };
    await Promise.all([
      conectores.email.agir(profills.id, "testar"),
      conectores.email.agir(pessoal.id, "testar"),
      conectores.email.lerCorpo(profills.id, local),
      conectores.email.lerCorpo(pessoal.id, local),
      conectores.sincronizar(),
    ]);
    expect(servidor.conexoes().length).toBeGreaterThanOrEqual(8);
    expect(servidor.maximoDeConexoes()).toBe(1);
  });

  test("entre o começo de uma conexão e o da seguinte ao mesmo servidor passa o intervalo", async () => {
    nova();
    const servidor = await imap();
    const conectores = ligar({ limites: { intervaloEntreConexoesDeEmailMs: 600 } });
    await conectores.pronto;
    const profills = await adicionar(conectores, servidor);
    const pessoal = await adicionar(conectores, servidor, PESSOAL, "Pessoal");
    await Promise.all([conectores.email.agir(profills.id, "testar"), conectores.email.agir(pessoal.id, "testar")]);
    const inicios = servidor.conexoes();
    const intervalos = inicios.slice(1).map((inicio, i) => inicio - inicios[i]!);
    expect(intervalos.length).toBe(3);
    // O portão mede o começo antes do aperto de mão do TLS, e o falso conta depois dele: a margem de metade do intervalo cobre a diferença entre dois apertos numa máquina lenta (o macOS do CI já mediu 100 ms). Sem o intervalo, as conexões saem a poucos milissegundos uma da outra.
    for (const intervalo of intervalos) expect(intervalo).toBeGreaterThanOrEqual(300);
  });
});

describe("e-mail: servidor alternativo da predefinição", () => {
  /**
   * A conta `profills` com a predefinição apontada a dois IMAP falsos: `padrao` é o servidor da
   * predefinição e `alternativo`, o outro nome do mesmo serviço.
   */
  function ligarComDois(padrao: ImapFalso | { readonly servidor: string; readonly porta: number }, alternativo: ImapFalso): OpcoesDosConectores {
    const primeiro = "servidor" in padrao ? padrao : { servidor: "127.0.0.1", porta: padrao.porta };
    return { limites: { servidoresDoEmail: { profills: [{ ...primeiro, seguranca: "tls" }, { servidor: "127.0.0.1", porta: alternativo.porta, seguranca: "tls" }] } } };
  }

  async function adicionarNaProfills(conectores: Conectores, servidor: string, porta: number, senha = SENHA): Promise<ContaEmailComEstado> {
    const pedido = await conectores.email.adicionar({ rotulo: "Profills", provedor: "profills", endereco: PROFILLS, servidor, porta, senha });
    if (!pedido.ok) throw new Error(`adicionar falhou: ${pedido.erro.codigo}`);
    await esperar(conectores, (e) => e.email.contas.some((c) => c.id === pedido.dados.id && c.estado.fase !== "testando"), "fim do teste");
    await contaAssentada(conectores, pedido.dados.id);
    return conta(conectores, pedido.dados.id);
  }

  test("o Conectar com o padrão fora conecta pelo alternativo, grava a troca e a mantém no reinício", async () => {
    const b = nova();
    const padrao = await imap({ modo: "fecha_na_saudacao" });
    const alternativo = await imap();
    const opcoes = ligarComDois(padrao, alternativo);
    const conectores = ligar(opcoes);
    await conectores.pronto;

    const adicionada = await adicionarNaProfills(conectores, "127.0.0.1", padrao.porta);
    expect(adicionada).toMatchObject({ estado: { fase: "conectado" }, config: { porta: alternativo.porta }, proximaTentativaEm: null });
    expect(padrao.conexoes().length).toBe(1);
    expect(alternativo.logins()).toEqual({ cifrados: 1, emTextoPuro: 0 });
    const troca = b.linhasDoRegistro.filter((linha) => linha.includes("email.servidor_trocado"));
    expect(troca.length).toBe(1);
    expect(JSON.parse(troca[0]!).campos).toEqual({ conta: adicionada.id, de: `127.0.0.1:${padrao.porta}`, para: `127.0.0.1:${alternativo.porta}` });

    await conectores.parar();
    const depois = b.ligar(opcoes);
    await depois.pronto;
    expect(conta(depois, adicionada.id)).toMatchObject({ estado: { fase: "conectado" }, config: { porta: alternativo.porta } });
    // O padrão segue em espera, e a conta, no alternativo, testa sem esperar.
    expect(await depois.email.agir(adicionada.id, "testar")).toMatchObject({ ok: true, dados: { estado: { fase: "conectado" }, proximaTentativaEm: null } });
    expect(padrao.conexoes().length).toBe(1);
  });

  test("a conta conectada cujo servidor para lê pelo alternativo na coleta e passa a usá-lo", async () => {
    const b = nova();
    const padrao = await imap();
    const alternativo = await imap();
    const opcoes = ligarComDois(padrao, alternativo);
    const conectores = ligar(opcoes);
    await conectores.pronto;
    const { id } = await adicionarNaProfills(conectores, "127.0.0.1", padrao.porta);
    expect(conta(conectores, id).config.porta).toBe(padrao.porta);
    padrao.trocarModo("fecha_na_saudacao");

    const rodada = await conectores.sincronizar();
    expect(rodada.fontes.find((f) => f.fonte === "email")).toMatchObject({ situacao: "leu" });
    expect(alternativo.comandos()).toContain("UID SEARCH");
    await contaAssentada(conectores, id);
    expect(conta(conectores, id)).toMatchObject({ estado: { fase: "conectado" }, config: { porta: alternativo.porta }, proximaTentativaEm: null });

    await conectores.parar();
    const depois = b.ligar(opcoes);
    await depois.pronto;
    expect(conta(depois, id).config.porta).toBe(alternativo.porta);
  });

  test("senha recusada no padrão não tenta o alternativo", async () => {
    nova();
    const padrao = await imap();
    const alternativo = await imap();
    const conectores = ligar(ligarComDois(padrao, alternativo));
    await conectores.pronto;
    const recusada = await adicionarNaProfills(conectores, "127.0.0.1", padrao.porta, "senha-errada");
    expect(recusada).toMatchObject({ estado: { fase: "atencao", problema: { codigo: "email_senha_recusada" } }, config: { porta: padrao.porta } });
    expect(alternativo.conexoes().length).toBe(0);
  });

  test("com os dois fora, a falha é a de sempre, a configuração fica, e os dois entram em espera", async () => {
    const b = nova();
    const padrao = await imap({ modo: "fecha_na_saudacao" });
    const alternativo = await imap({ modo: "fecha_na_saudacao" });
    const conectores = ligar(ligarComDois(padrao, alternativo));
    await conectores.pronto;
    const falhou = await adicionarNaProfills(conectores, "127.0.0.1", padrao.porta);
    expect(falhou).toMatchObject({ estado: { fase: "atencao", problema: { codigo: "email_servidor_inacessivel" } }, config: { porta: padrao.porta } });
    expect([padrao.conexoes().length, alternativo.conexoes().length]).toEqual([1, 1]);
    expect(minutosAte(b, falhou.proximaTentativaEm)).toBe(2);

    // Os dois em espera: o Conectar é recusado antes de testar, e nenhum dos dois recebe conexão.
    expect(erroDe(await conectores.email.agir(falhou.id, "conectar", { senha: SENHA }))).toMatchObject({ codigo: "email_servidor_em_espera", proximaTentativaEm: falhou.proximaTentativaEm });
    expect([padrao.conexoes().length, alternativo.conexoes().length]).toEqual([1, 1]);
  });

  test("com só o alternativo em espera, a conta no padrão não espera por ele", async () => {
    const b = nova();
    const padrao = await imap();
    const alternativo = await imap({ modo: "fecha_na_saudacao" });
    const conectores = ligar(ligarComDois(padrao, alternativo));
    await conectores.pronto;
    // Outra conta, no alternativo digitado como servidor, põe ele em espera.
    const pessoal = await conectores.email.adicionar({ rotulo: "Pessoal", provedor: "outro", endereco: PESSOAL, servidor: "127.0.0.1", porta: alternativo.porta, seguranca: "tls", senha: SENHA });
    if (!pessoal.ok) throw new Error(pessoal.erro.codigo);
    await esperar(conectores, (e) => e.email.contas.some((c) => c.id === pessoal.dados.id && c.estado.fase === "atencao"), "pessoal em atenção");
    expect(minutosAte(b, conta(conectores, pessoal.dados.id).proximaTentativaEm)).toBe(2);

    const profills = await adicionarNaProfills(conectores, "127.0.0.1", padrao.porta);
    expect(profills).toMatchObject({ estado: { fase: "conectado" }, config: { porta: padrao.porta }, proximaTentativaEm: null });
    expect(alternativo.conexoes().length).toBe(1);
  });

  test("servidor digitado à mão nunca troca", async () => {
    nova();
    const padrao = await imap();
    const alternativo = await imap();
    const digitado = await imap({ modo: "fecha_na_saudacao" });
    const conectores = ligar(ligarComDois(padrao, alternativo));
    await conectores.pronto;
    const falhou = await adicionarNaProfills(conectores, "127.0.0.1", digitado.porta);
    expect(falhou).toMatchObject({ estado: { fase: "atencao", problema: { codigo: "email_servidor_inacessivel" } }, config: { porta: digitado.porta } });
    expect([padrao.conexoes().length, alternativo.conexoes().length]).toEqual([0, 0]);
  });

  test("sem rede nesta máquina não troca: o pedido nunca chegou ao servidor", async () => {
    nova();
    const alternativo = await imap();
    const conectores = ligar(ligarComDois({ servidor: "naoexiste.invalid", porta: 993 }, alternativo));
    await conectores.pronto;
    const falhou = await adicionarNaProfills(conectores, "naoexiste.invalid", 993);
    expect(falhou).toMatchObject({ estado: { fase: "atencao", problema: { codigo: "email_servidor_inacessivel" } }, config: { servidor: "naoexiste.invalid" }, proximaTentativaEm: null });
    expect(alternativo.conexoes().length).toBe(0);
  });
});
