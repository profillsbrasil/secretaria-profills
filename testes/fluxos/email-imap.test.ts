import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { Segredo } from "../../nucleo/cofre";
import {
  coletarCabecalhos,
  lerCorpoDoEmail,
  type EntradaDaColeta,
} from "../../nucleo/conectores/email/imap";
import type { PortaoDoEmail } from "../../nucleo/conectores/email/portao";
import type { ConhecidoDaConta, ConfigEmail, EnderecoEmail, Instante } from "../../nucleo/dominio";
import { gerarCertificado } from "../falsos/certificado";
import { iniciarImapFalso, type ImapFalso, type MensagemDoFalso, type PastaDoFalso } from "../falsos/imap";

setDefaultTimeout(30_000);

const certificado = gerarCertificado();
const ENDERECO = "vendedor@exemplo.test";
const SENHA = "CANARIO-senha-imap-leitura-4d8";
const AGORA = "2026-11-13T12:00:00.000Z" as Instante;
const servidores: ImapFalso[] = [];
/** Estes testes olham só o IMAP: o portão deixa toda conexão passar na hora. A espera tem os testes dela. */
const LIVRE: PortaoDoEmail = { esperaAte: () => null, passar: async (_config, _sinal, conectar) => (await conectar()).resultado };

afterEach(async () => {
  await Promise.all(servidores.splice(0).map((servidor) => servidor.parar()));
});

const diasAtras = (dias: number) => new Date(Date.parse(AGORA) - dias * 86_400_000).toISOString();

function mensagem(uid: number, extra: Partial<MensagemDoFalso> = {}): MensagemDoFalso {
  return {
    uid,
    dataInterna: diasAtras(1),
    de: { nome: "Compras Canário", endereco: "compras@cliente.exemplo.test" },
    para: [ENDERECO],
    assunto: `Pedido número ${uid}`,
    messageId: `<m${uid}@exemplo.test>`,
    corpo: { texto: `Corpo ${uid}` },
    ...extra,
  };
}

const entrada = (mensagens: MensagemDoFalso[], uidValidity = 1731500000): PastaDoFalso => ({ caminho: "INBOX", uidValidity, mensagens });
const enviados = (mensagens: MensagemDoFalso[], uidValidity = 77): PastaDoFalso => ({ caminho: "Enviados", specialUse: "\\Sent", uidValidity, mensagens });

async function subir(pastas: PastaDoFalso[], extra: { objectId?: boolean; modo?: "trava_no_fetch" } = {}): Promise<{ servidor: ImapFalso; config: ConfigEmail }> {
  const servidor = await iniciarImapFalso({ seguranca: "tls", certificado, contas: { [ENDERECO]: SENHA }, caixas: { [ENDERECO]: pastas }, ...extra });
  servidores.push(servidor);
  return { servidor, config: { endereco: ENDERECO as EnderecoEmail, servidor: "127.0.0.1", porta: servidor.porta, seguranca: "tls" } };
}

const SEM_NADA: ConhecidoDaConta = {
  entrada: { caminho: null, uidValidity: null, uids: new Set() },
  enviados: { caminho: null, uidValidity: null, uids: new Set() },
};

function entradaDaColeta(config: ConfigEmail, extra: Partial<EntradaDaColeta> = {}): EntradaDaColeta {
  return { config, senha: Segredo.de(SENHA), caExtra: certificado.certificado, janelaDias: 30, agora: AGORA, conhecido: SEM_NADA, ...extra };
}

async function coletar(config: ConfigEmail, extra: Partial<EntradaDaColeta> = {}, sinal?: AbortSignal) {
  const resultado = await coletarCabecalhos(LIVRE, entradaDaColeta(config, extra), sinal);
  if (!resultado.ok) throw new Error(`coleta falhou: ${resultado.motivo}`);
  return resultado.coleta;
}

const uidsPedidos = (servidor: ImapFalso) =>
  servidor.linhas().flatMap((linha) => {
    const achado = /UID FETCH ([\d,:*]+) \(UID ENVELOPE/.exec(linha);
    return achado?.[1] === undefined ? [] : achado[1].split(",").map(Number);
  });

describe("coleta de cabeçalhos pelo IMAP", () => {
  test("lê a entrada e a pasta com \\Sent, sem corpo, e acha a pasta pelo specialUse", async () => {
    const { servidor, config } = await subir([entrada([mensagem(1), mensagem(2)]), enviados([mensagem(1, { de: { endereco: ENDERECO }, para: ["compras@cliente.exemplo.test"] })])]);
    const coleta = await coletar(config);
    expect(coleta.semEnviados).toBe(false);
    expect(coleta.pastas.map((p) => [p.pasta, p.caminho, p.uidValidity, p.cabecalhos.length, p.cortado, p.ilegiveis])).toEqual([
      ["entrada", "INBOX", "1731500000", 2, false, 0],
      ["enviados", "Enviados", "77", 1, false, 0],
    ]);
    expect(coleta.pastas[0]?.cabecalhos.map((c) => c.uid)).toEqual([2, 1]);
    expect(coleta.pastas[0]?.cabecalhos[0]).toMatchObject({ assunto: "Pedido número 2", remetenteNome: "Compras Canário", messageId: "m2@exemplo.test" });
    expect(coleta.pastas[1]?.cabecalhos[0]).toMatchObject({ pasta: "enviados", daConta: true });
    expect(servidor.linhas().join("\n")).not.toContain("BODY.PEEK[1");
  });

  test("pede só os uids que o banco ainda não tem, dos mais novos para os mais antigos", async () => {
    const { servidor, config } = await subir([entrada([mensagem(1), mensagem(2), mensagem(3), mensagem(4)])]);
    const conhecido: ConhecidoDaConta = { ...SEM_NADA, entrada: { caminho: "INBOX", uidValidity: "1731500000", uids: new Set([1, 3]) } };
    const coleta = await coletar(config, { conhecido });
    expect(coleta.pastas[0]?.cabecalhos.map((c) => c.uid)).toEqual([4, 2]);
    expect(uidsPedidos(servidor)).toEqual([4, 2]);
  });

  test("senha recusada vira FalhaDoImap, sem a senha no detalhe", async () => {
    const { config } = await subir([entrada([])]);
    const resultado = await coletarCabecalhos(LIVRE, entradaDaColeta(config, { senha: Segredo.de("CANARIO-senha-errada") }));
    expect(resultado).toMatchObject({ ok: false, motivo: "senha_recusada" });
    expect(JSON.stringify(resultado)).not.toContain("CANARIO-senha-errada");
  });

  test("sinal já abortado não abre conexão", async () => {
    const { servidor, config } = await subir([entrada([mensagem(1)])]);
    const resultado = await coletarCabecalhos(LIVRE, entradaDaColeta(config), AbortSignal.abort());
    expect(resultado.ok).toBe(false);
    expect(servidor.comandos()).toEqual([]);
  });
});

describe("leitura do corpo pelo IMAP", () => {
  async function corpo(m: MensagemDoFalso, uidValidity = "1731500000", uid = m.uid) {
    const { config } = await subir([entrada([m])]);
    return lerCorpoDoEmail(LIVRE, { config, senha: Segredo.de(SENHA), caExtra: certificado.certificado, caminho: "INBOX", uidValidity, uid });
  }

  test("só HTML: o texto visível, e o completo traz o comentário", async () => {
    const lido = await corpo(mensagem(1, { corpo: { html: "<p>Segue <b>proposta</b>.</p><!-- CANARIO-COMENTARIO -->" } }));
    expect(lido).toMatchObject({ ok: true, corpo: { texto: "Segue proposta.", origem: "html" } });
    expect(lido.ok && lido.corpo.textoParaSinais).toContain("CANARIO-COMENTARIO");
    expect(lido.ok && lido.corpo.texto).not.toContain("CANARIO-COMENTARIO");
  });

  test("nenhum: só anexo, e o anexo de texto não é escolhido", async () => {
    expect(await corpo(mensagem(1, { corpo: {} }))).toMatchObject({ ok: true, corpo: { texto: "", origem: "nenhum" } });
    const comAnexo = await corpo(mensagem(2, { corpo: { anexoDeTexto: "CANARIO-ANEXO" } }));
    expect(comAnexo).toMatchObject({ ok: true, corpo: { texto: "", origem: "nenhum" } });
    expect(JSON.stringify(comAnexo)).not.toContain("CANARIO-ANEXO");
  });

  test("texto com anexo ao lado: lê o corpo e não o anexo", async () => {
    const lido = await corpo(mensagem(1, { corpo: { texto: "o corpo", anexoDeTexto: "CANARIO-ANEXO" } }));
    expect(lido).toMatchObject({ ok: true, corpo: { texto: "o corpo", origem: "texto" } });
  });
});
