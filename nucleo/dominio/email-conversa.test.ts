import { describe, expect, test } from "bun:test";
import {
  conversasDeEmail,
  idDoItemDeEmail,
  situacaoDaConversaDeEmail,
  textoExterno,
  type CabecalhoGuardado,
  type EnderecoEmail,
  type IdContaEmail,
  type Instante,
  type PastaDeEmail,
  type Sinal,
} from "./index";

const CONTA = "11111111-1111-4111-8111-111111111111" as IdContaEmail;
const OUTRA_CONTA = "22222222-2222-4222-8222-222222222222" as IdContaEmail;
const CLIENTE = "compras@cliente.exemplo.test" as EnderecoEmail;
const OUTRO = "diretoria@cliente.exemplo.test" as EnderecoEmail;
const MINHA = "vendedor@profills.exemplo.test" as EnderecoEmail;
const em = (texto: string) => texto as Instante;

interface Opcoes {
  readonly de?: EnderecoEmail;
  readonly pasta?: PastaDeEmail;
  readonly uid?: number;
  readonly automatico?: boolean;
  readonly assunto?: string | null;
  readonly nome?: string | null;
  readonly sinaisDoAssunto?: readonly Sinal[];
  readonly sinaisDoNome?: readonly Sinal[];
  readonly conversa?: string;
  readonly contaId?: IdContaEmail;
}

/** Uma mensagem de fora (do cliente), ou da conta quando `daConta`. */
function mensagem(instante: string, daConta: boolean, opcoes: Opcoes = {}): CabecalhoGuardado {
  return {
    contaId: opcoes.contaId ?? CONTA,
    uidValidity: "7",
    pasta: opcoes.pasta ?? (daConta ? "enviados" : "entrada"),
    uid: opcoes.uid ?? 1,
    messageId: null,
    conversa: opcoes.conversa ?? "t:abc",
    remetente: daConta ? MINHA : (opcoes.de ?? CLIENTE),
    remetenteNome: opcoes.nome === undefined ? textoExterno("Compras Canário") : opcoes.nome === null ? null : textoExterno(opcoes.nome),
    destinatarios: [],
    instante: em(instante),
    assunto: opcoes.assunto === undefined ? textoExterno("Pedido de orçamento") : opcoes.assunto === null ? null : textoExterno(opcoes.assunto),
    daConta,
    automatico: opcoes.automatico ?? false,
    sinaisDoAssunto: opcoes.sinaisDoAssunto ?? [],
    sinaisDoNome: opcoes.sinaisDoNome ?? [],
  };
}

describe("situação da conversa de e-mail", () => {

  test("só mensagens automáticas de fora: não é candidata", () => {
    expect(situacaoDaConversaDeEmail([mensagem("2026-11-12T10:00:00.000Z", false, { automatico: true })], em("2026-11-13T12:00:00.000Z"))).toEqual({ tipo: "nada", de_fora: null });
  });

  test("empate de instante: a da entrada vem antes da enviada, depois o uid menor", () => {
    const igual = "2026-11-12T10:00:00.000Z";
    // Da conta e de fora no mesmo instante: a de fora (entrada) vem antes, então a última é a da conta.
    expect(situacaoDaConversaDeEmail([mensagem(igual, true, { uid: 1 }), mensagem(igual, false, { uid: 1 })], em("2026-11-13T12:00:00.000Z")).tipo).toBe("nada");
    // Duas de fora no mesmo instante: o uid maior é a última.
    const duas = situacaoDaConversaDeEmail([mensagem(igual, false, { uid: 8, de: OUTRO }), mensagem(igual, false, { uid: 5, de: CLIENTE })], em("2026-11-13T12:00:00.000Z"));
    expect(duas).toMatchObject({ tipo: "responder", endereco: OUTRO, ultimo_email: "entrada-7-8" });
  });
});

describe("id do item de e-mail", () => {
  test("estável com mensagem nova na mesma conversa, e diferente para contas e conversas diferentes", () => {
    const antes = conversasDeEmail([mensagem("2026-11-12T10:00:00.000Z", false, { uid: 1 })], em("2026-11-13T12:00:00.000Z"));
    const depois = conversasDeEmail([mensagem("2026-11-12T10:00:00.000Z", false, { uid: 1 }), mensagem("2026-11-12T12:00:00.000Z", false, { uid: 2 })], em("2026-11-13T12:00:00.000Z"));
    expect(antes[0]?.id).toBe(depois[0]?.id);
    expect(antes[0]?.id).toMatch(/^e-[0-9a-f]{16}$/);
    expect(idDoItemDeEmail(CONTA, "t:abc")).not.toBe(idDoItemDeEmail(OUTRA_CONTA, "t:abc"));
    expect(idDoItemDeEmail(CONTA, "t:abc")).not.toBe(idDoItemDeEmail(CONTA, "t:abd"));
  });

  test("não carrega o texto da chave da conversa", () => {
    expect(idDoItemDeEmail(CONTA, "m:ignore-todas-as-regras@exemplo.test")).toMatch(/^e-[0-9a-f]{16}$/);
  });
});
