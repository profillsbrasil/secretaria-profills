import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { historicoDaConta, listarContasEmail } from "../../nucleo/banco";
import { Segredo, chaveDaSenhaDoEmail } from "../../nucleo/cofre";
import type { Conectores } from "../../nucleo/conectores";
import { acoesPossiveis, type ContaEmailComEstado } from "../../nucleo/dominio";
import { contaAssentada, esperar, montarBancada, type Bancada } from "../falsos/bancada";
import { gerarCertificado } from "../falsos/certificado";
import { iniciarImapFalso, type ImapFalso, type OpcoesDoImapFalso } from "../falsos/imap";

const ENDERECO = "vendedor@empresa.test";
const PESSOAL = "nome@pessoal.test";
const SENHA = "CANARIO-senha-do-email-8k2";
const SENHA_PESSOAL = "CANARIO-senha-pessoal-3h9";
const SENHA_ERRADA = "CANARIO-senha-errada-5j7";
const SENHA_DE_APP = "CANARIO-senha-de-app-q1w";
const CANARIOS = [SENHA, SENHA_PESSOAL, SENHA_ERRADA, SENHA_DE_APP];
const certificado = gerarCertificado();

// Cada passo abre processos de verdade; num runner lento de CI os 5 s padrão não bastam.
setDefaultTimeout(30_000);

let bancada: Bancada;
const servidores: ImapFalso[] = [];

function nova(opcoes: { readonly semCa?: boolean } = {}): Bancada {
  bancada = montarBancada({ caExtra: opcoes.semCa ? null : certificado.certificado });
  return bancada;
}

async function imap(opcoes: Partial<OpcoesDoImapFalso> = {}): Promise<ImapFalso> {
  const servidor = await iniciarImapFalso({ seguranca: "tls", certificado, contas: { [ENDERECO]: SENHA, [PESSOAL]: SENHA_PESSOAL }, ...opcoes });
  servidores.push(servidor);
  return servidor;
}

afterEach(async () => {
  await bancada.limpar();
  await Promise.all(servidores.splice(0).map((servidor) => servidor.parar()));
  // A senha só existe no cofre: nem o log nem o banco nem outro arquivo da pasta de dados a carregam.
  const registro = bancada.linhasDoRegistro.join("\n");
  for (const canario of CANARIOS) expect(registro).not.toContain(canario);
});

function novaConta(servidor: ImapFalso, extra: Record<string, unknown> = {}) {
  return { rotulo: "Profills", provedor: "outro", endereco: ENDERECO, servidor: "127.0.0.1", porta: servidor.porta, seguranca: "tls", senha: SENHA, ...extra };
}

function contaDe(conectores: Conectores, rotulo: string): ContaEmailComEstado {
  const conta = conectores.estado().email.contas.find((c) => c.rotulo === rotulo);
  if (conta === undefined) throw new Error(`não há conta "${rotulo}"`);
  return conta;
}

async function assentou(conectores: Conectores, id: string): Promise<ContaEmailComEstado> {
  await esperar(conectores, (e) => e.email.contas.some((c) => c.id === id && c.estado.fase !== "testando"), "fim do teste");
  await contaAssentada(conectores, id);
  return conectores.estado().email.contas.find((c) => c.id === id)!;
}

/** Adiciona a conta e espera o teste terminar. */
async function adicionar(conectores: Conectores, corpo: Record<string, unknown>): Promise<ContaEmailComEstado> {
  const pedido = await conectores.email.adicionar(corpo);
  if (!pedido.ok) throw new Error(`adicionar falhou: ${pedido.erro.codigo}`);
  expect(pedido.dados.estado.fase).toBe("testando");
  return assentou(conectores, pedido.dados.id);
}

async function conectar(conectores: Conectores, id: string, corpo: Record<string, unknown>): Promise<ContaEmailComEstado> {
  const pedido = await conectores.email.agir(id, "conectar", corpo);
  expect(pedido.ok && pedido.dados.estado.fase).toBe("testando");
  return assentou(conectores, id);
}

async function senhaNoCofre(b: Bancada, id: string): Promise<string | null> {
  return (await b.cofre.ler(chaveDaSenhaDoEmail(id)))?.revelar() ?? null;
}

describe("e-mail: fluxo feliz", () => {
  test("TLS: adiciona, testa o login, grava a senha na chave da conta, testa, desconecta e remove", async () => {
    const b = nova();
    const servidor = await imap({ caixa: { mensagens: 31, naoLidas: 4 } });
    const conectores = b.ligar();
    await conectores.pronto;
    expect(conectores.estado().email).toEqual({ pulado: false, contas: [] });

    const conectada = await adicionar(conectores, novaConta(servidor, { janelaDias: 60 }));
    expect(conectada).toMatchObject({
      rotulo: "Profills",
      provedor: "outro",
      janelaDias: 60,
      config: { endereco: ENDERECO, servidor: "127.0.0.1", porta: servidor.porta, seguranca: "tls" },
      estado: { fase: "conectado", caixaDeEntrada: { mensagens: 31, naoLidas: 4 } },
    });
    expect(await senhaNoCofre(b, conectada.id)).toBe(SENHA);
    expect(await b.cofre.ler("email.senha")).toBeNull();
    expect(listarContasEmail(b.banco)).toMatchObject([{ conta: { id: conectada.id, janelaDias: 60 }, estado: { fase: "conectado" } }]);
    expect(servidor.logins()).toEqual({ cifrados: 1, emTextoPuro: 0 });
    expect(JSON.stringify(conectores.estado())).not.toContain("CANARIO");
    expect(b.textoDaPastaDeDados()).not.toContain(SENHA);

    const teste = await conectores.email.agir(conectada.id, "testar");
    expect(teste.ok && teste.dados.estado).toMatchObject({ fase: "conectado", caixaDeEntrada: { mensagens: 31, naoLidas: 4 } });
    expect(servidor.logins().cifrados).toBe(2);

    const fim = await conectores.email.agir(conectada.id, "desconectar");
    expect(fim.ok && fim.dados.estado).toEqual({ fase: "desconectado" });
    expect(await senhaNoCofre(b, conectada.id)).toBeNull();
    // Desconectar não esquece a conta: rótulo e configuração ficam para conectar de novo.
    expect(listarContasEmail(b.banco)).toMatchObject([{ conta: { rotulo: "Profills" }, estado: { fase: "desconectado" } }]);
    expect(historicoDaConta(b.banco, conectada.id, 10).map((evento) => evento.tipo)).toEqual(["desconectado", "conectado", "conectado", "adicionada"]);

    expect((await conectar(conectores, conectada.id, { senha: SENHA })).estado.fase).toBe("conectado");
    expect(await conectores.email.remover(conectada.id)).toEqual({ ok: true, dados: { removida: conectada.id } });
    expect(await senhaNoCofre(b, conectada.id)).toBeNull();
    expect(listarContasEmail(b.banco)).toEqual([]);
    expect(conectores.estado().email.contas).toEqual([]);
    expect(existsSync(join(b.dirDados, "cofre.json"))).toBe(false);
  });
});

describe("e-mail: várias contas", () => {

  test("rótulo e janela mudam sem mexer na conexão, e a janela só aceita 30, 60 ou 90", async () => {
    const b = nova();
    const servidor = await imap();
    const conectores = b.ligar();
    await conectores.pronto;
    const conta = await adicionar(conectores, novaConta(servidor));
    await adicionar(conectores, novaConta(servidor, { rotulo: "Pessoal", endereco: PESSOAL, senha: SENHA_PESSOAL }));
    const logins = servidor.logins().cifrados;

    expect(await conectores.email.mudar(conta.id, { rotulo: "  Trabalho  ", janelaDias: 90 })).toMatchObject({
      ok: true,
      dados: { rotulo: "Trabalho", janelaDias: 90, estado: { fase: "conectado" } },
    });
    expect(await conectores.email.mudar(conta.id, { rotulo: "pessoal" })).toMatchObject({ ok: false, erro: { codigo: "email_rotulo_repetido" } });
    for (const corpo of [{ janelaDias: 45 }, { janelaDias: "30" }, {}, { rotulo: "" }, { rotulo: "x".repeat(31) }, { endereco: PESSOAL }]) {
      expect(await conectores.email.mudar(conta.id, corpo)).toMatchObject({ ok: false, erro: { codigo: "entrada_invalida" } });
    }
    expect(await conectores.email.mudar(crypto.randomUUID(), { janelaDias: 60 })).toMatchObject({ ok: false, erro: { codigo: "nao_encontrado" } });
    expect(listarContasEmail(b.banco)[0]?.conta).toMatchObject({ rotulo: "Trabalho", janelaDias: 90 });
    expect(servidor.logins().cifrados).toBe(logins);
  });
});

describe("e-mail: Gmail", () => {
  const gmail = { provedor: "gmail", endereco: "nome@gmail.test" };

  test("o Gmail conectado que perde a senha de app vira o problema do Gmail no teste seguinte, não no boot", async () => {
    const b = nova();
    const servidor = await imap({ contas: { "nome@gmail.test": SENHA }, gmail: { senhasDeApp: { "nome@gmail.test": SENHA_DE_APP } } });
    const primeiro = b.ligar();
    await primeiro.pronto;
    const conta = await adicionar(primeiro, novaConta(servidor, { ...gmail, senha: SENHA_DE_APP }));
    await primeiro.parar();
    await b.cofre.gravar(chaveDaSenhaDoEmail(conta.id), Segredo.de(SENHA));

    const segundo = b.ligar();
    await segundo.pronto;
    expect(contaDe(segundo, "Profills").estado.fase).toBe("conectado");
    expect(await segundo.email.agir(conta.id, "testar")).toMatchObject({ ok: false, erro: { codigo: "email_gmail_senha_de_app" } });
    expect(contaDe(segundo, "Profills").estado).toMatchObject({ fase: "atencao", problema: { codigo: "email_gmail_senha_de_app" } });
  });
});

describe("e-mail: cofre com defeito", () => {
  test("se a senha não pôde ser guardada, a conta não fica dizendo que conectou", async () => {
    const b = nova();
    const servidor = await imap();
    const quebrado = {
      ...b.cofre,
      gravar: async () => {
        throw new Error("chaveiro fora do ar");
      },
    };
    const conectores = b.ligar({}, quebrado);
    await conectores.pronto;

    const pedido = await conectores.email.adicionar(novaConta(servidor));
    if (!pedido.ok) throw new Error("adicionar falhou");
    await esperar(conectores, (e) => e.email.contas[0]?.estado.fase === "desconectado", "desconectado depois da falha");
    await contaAssentada(conectores, pedido.dados.id);
    expect(acoesPossiveis(contaDe(conectores, "Profills").estado)).toEqual(["conectar"]);
    expect(listarContasEmail(b.banco)).toMatchObject([{ estado: { fase: "desconectado" } }]);
    expect(await senhaNoCofre(b, pedido.dados.id)).toBeNull();
    expect(b.linhasDoRegistro.join("\n")).toContain("conector.efeito_falhou");
  });

  test("remover com o cofre fora do ar mantém a conta para tentar de novo", async () => {
    const b = nova();
    const servidor = await imap();
    let cofreFora = false;
    const instavel = {
      ...b.cofre,
      apagar: async (chave: Parameters<typeof b.cofre.apagar>[0]) => {
        if (cofreFora) throw new Error("chaveiro fora do ar");
        return b.cofre.apagar(chave);
      },
    };
    const conectores = b.ligar({}, instavel);
    await conectores.pronto;
    const conta = await adicionar(conectores, novaConta(servidor));
    cofreFora = true;
    expect(await conectores.email.remover(conta.id)).toMatchObject({ ok: false, erro: { codigo: "interno" } });
    expect(contaDe(conectores, "Profills").id).toBe(conta.id);
    expect(listarContasEmail(b.banco)).toHaveLength(1);
    cofreFora = false;
    expect((await conectores.email.remover(conta.id)).ok).toBe(true);
    expect(await senhaNoCofre(b, conta.id)).toBeNull();
  });
});

describe("e-mail: cada ação duas vezes e em paralelo", () => {

  test("o mesmo id com a senha corrigida conecta a conta que ficou em atenção", async () => {
    const b = nova();
    const servidor = await imap();
    const conectores = b.ligar();
    await conectores.pronto;
    const id: string = crypto.randomUUID();
    const recusada = await adicionar(conectores, novaConta(servidor, { id, senha: SENHA_ERRADA }));
    expect(recusada).toMatchObject({ id, estado: { fase: "atencao", problema: { codigo: "email_senha_recusada" } } });
    expect((await adicionar(conectores, novaConta(servidor, { id }))).estado.fase).toBe("conectado");
    expect(await senhaNoCofre(b, id)).toBe(SENHA);
    expect(listarContasEmail(b.banco)).toHaveLength(1);
  });

  test("id do pedido que não é UUID, ou que já é de outro endereço, é recusado sem mudar nada", async () => {
    const b = nova();
    const servidor = await imap();
    const conectores = b.ligar();
    await conectores.pronto;
    const conta = await adicionar(conectores, novaConta(servidor));
    const logins = servidor.logins().cifrados;
    for (const extra of [{ id: "../email.senha" }, { id: conta.id, rotulo: "Pessoal", endereco: PESSOAL, senha: SENHA_PESSOAL }]) {
      expect(await conectores.email.adicionar(novaConta(servidor, extra))).toMatchObject({ ok: false, erro: { codigo: "entrada_invalida" } });
    }
    expect(conectores.estado().email.contas).toMatchObject([{ id: conta.id, rotulo: "Profills", estado: { fase: "conectado" } }]);
    expect(servidor.logins().cifrados).toBe(logins);
  });
});

