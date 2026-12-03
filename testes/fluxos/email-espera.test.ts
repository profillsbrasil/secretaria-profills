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
    const conectores = ligar({ limites: { intervaloEntreConexoesDeEmailMs: 250 } });
    await conectores.pronto;
    const profills = await adicionar(conectores, servidor);
    const pessoal = await adicionar(conectores, servidor, PESSOAL, "Pessoal");
    await Promise.all([conectores.email.agir(profills.id, "testar"), conectores.email.agir(pessoal.id, "testar")]);
    const inicios = servidor.conexoes();
    const intervalos = inicios.slice(1).map((inicio, i) => inicio - inicios[i]!);
    expect(intervalos.length).toBe(3);
    // O portão mede o começo antes do aperto de mão do TLS, e o falso conta depois dele: a margem cobre a diferença entre dois apertos. Sem o intervalo, as conexões saem a poucos milissegundos uma da outra.
    for (const intervalo of intervalos) expect(intervalo).toBeGreaterThanOrEqual(200);
  });
});
