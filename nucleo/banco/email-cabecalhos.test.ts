import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  corteDaJanela,
  lerEnderecoEmail,
  type CabecalhoDeEmail,
  type ColetaDaConta,
  type ColetaDaPasta,
  type ContaEmail,
  type EnderecoEmail,
  type IdContaEmail,
  type Instante,
  type PastaDeEmail,
  type TextoExterno,
} from "../dominio";
import {
  garantirInstalacao,
  gravarColetaDeEmail,
  gravarContaEmail,
  inserirContaEmail,
  lerCabecalhoDeEmail,
  listarCabecalhos,
  prepararBanco,
  type BancoAberto,
} from "./index";

const AGORA = "2026-11-13T12:00:00.000Z" as Instante;
const DEPOIS = "2026-11-13T12:05:00.000Z" as Instante;
const CORTE = corteDaJanela(AGORA, 30);
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

function preparar(): BancoAberto {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-cabecalhos-"));
  pastas.push(pasta);
  const banco = prepararBanco({
    caminho: join(pasta, "secretaria.db"),
    caminhoDoVendedor: join(pasta, "meu.db"),
    dirBackups: join(pasta, "backups"),
    pastaDoVendedor: join(pasta, "meu"),
    agora: AGORA,
  });
  abertos.push(banco);
  garantirInstalacao(banco, AGORA);
  return banco;
}

function conta(banco: BancoAberto, rotulo: string, endereco: string): ContaEmail {
  const nova: ContaEmail = {
    id: crypto.randomUUID() as IdContaEmail,
    rotulo,
    provedor: "outro",
    config: { endereco: lerEnderecoEmail(endereco)!, servidor: "imap.exemplo.test", porta: 993, seguranca: "tls" },
    janelaDias: 30,
  };
  const inserida = inserirContaEmail(banco, nova, AGORA);
  if (!inserida.ok) throw new Error("conta não inserida");
  gravarContaEmail(banco, nova.id, CONECTADO, undefined, "teste_ok", AGORA);
  return nova;
}

const CONECTADO = { fase: "conectado", verificadoEm: AGORA, caixaDeEntrada: { mensagens: 1, naoLidas: 0 } } as const;

function cabecalho(pasta: PastaDeEmail, uid: number, instante: string, extra: Partial<CabecalhoDeEmail> = {}): CabecalhoDeEmail {
  return {
    pasta,
    uid,
    messageId: `m${uid}@exemplo.test`,
    conversa: `m:m${uid}@exemplo.test`,
    remetente: "compras@cliente.exemplo.test" as EnderecoEmail,
    remetenteNome: "Compras Canário" as TextoExterno,
    destinatarios: ["vendedor@exemplo.test" as EnderecoEmail],
    instante: instante as Instante,
    assunto: `Assunto ${uid}` as TextoExterno,
    daConta: pasta === "enviados",
    automatico: false,
    sinaisDoAssunto: [],
    sinaisDoNome: [],
    ...extra,
  };
}

function pasta(pastaDeEmail: PastaDeEmail, uidValidity: string, cabecalhos: CabecalhoDeEmail[], extra: Partial<ColetaDaPasta> = {}): ColetaDaPasta {
  return { pasta: pastaDeEmail, caminho: pastaDeEmail === "entrada" ? "INBOX" : "Sent", uidValidity, cabecalhos, cortado: false, ilegiveis: 0, ...extra };
}

const coleta = (...pastasDaColeta: ColetaDaPasta[]): ColetaDaConta => ({ pastas: pastasDaColeta, semEnviados: false });

describe("gravar a coleta", () => {

  test("a segunda coleta acrescenta sem duplicar e o ultimo_uid só sobe", () => {
    const banco = preparar();
    const a = conta(banco, "Profills", "vendedor@exemplo.test");
    gravarColetaDeEmail(banco, a.id, coleta(pasta("entrada", "5", [cabecalho("entrada", 10, "2026-11-12T10:00:00.000Z")])), CORTE, AGORA);
    gravarColetaDeEmail(banco, a.id, coleta(pasta("entrada", "5", [cabecalho("entrada", 4, "2026-11-12T11:00:00.000Z")])), CORTE, DEPOIS);
    expect(listarCabecalhos(banco, { limite: 50 }).map((item) => item.uid)).toEqual([4, 10]);
    expect(banco.sqlite.query("SELECT ultimo_uid, lido_em FROM email_cursor").get()).toEqual({ ultimo_uid: 10, lido_em: DEPOIS });
  });

  test("UIDVALIDITY novo apaga a pasta e recomeça; o id antigo deixa de achar a mensagem", () => {
    const banco = preparar();
    const a = conta(banco, "Profills", "vendedor@exemplo.test");
    gravarColetaDeEmail(
      banco,
      a.id,
      coleta(pasta("entrada", "5", [cabecalho("entrada", 1, "2026-11-12T10:00:00.000Z")]), pasta("enviados", "9", [cabecalho("enviados", 1, "2026-11-12T10:00:00.000Z")])),
      CORTE,
      AGORA,
    );
    expect(lerCabecalhoDeEmail(banco, a.id, { pasta: "entrada", uidValidity: "5", uid: 1 })?.caminho).toBe("INBOX");
    gravarColetaDeEmail(banco, a.id, coleta(pasta("entrada", "6", [cabecalho("entrada", 2, "2026-11-12T12:00:00.000Z")])), CORTE, DEPOIS);
    expect(listarCabecalhos(banco, { limite: 50 }).map((item) => [item.pasta, item.uid, item.uidValidity])).toEqual([
      ["entrada", 2, "6"],
      ["enviados", 1, "9"],
    ]);
    expect(lerCabecalhoDeEmail(banco, a.id, { pasta: "entrada", uidValidity: "5", uid: 1 })).toBeNull();
    expect(lerCabecalhoDeEmail(banco, a.id, { pasta: "entrada", uidValidity: "6", uid: 2 })).not.toBeNull();
    expect(banco.sqlite.query("SELECT ultimo_uid FROM email_cursor WHERE pasta = 'entrada'").get()).toEqual({ ultimo_uid: 2 });
  });
});
