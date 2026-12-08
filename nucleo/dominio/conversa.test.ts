import { describe, expect, test } from "bun:test";
import {
  montarMensagem,
  situacaoComIlegiveis,
  situacaoDaConversa,
  type EntradaDeMensagem,
  type Instante,
  type Mensagem,
} from "./index";

let sequencia = 0;

/** `em` em UTC; Brasília fica 3 horas atrás o ano todo. */
function msg(daConta: boolean, em: string, texto: string, parcial: Partial<EntradaDeMensagem> = {}): Mensagem {
  sequencia += 1;
  return montarMensagem({
    id: `3EB0CANARIO${String(sequencia).padStart(3, "0")}`,
    conversa: "5511900000001@s.whatsapp.net",
    daConta,
    em: em as Instante,
    apagada: false,
    reacaoA: "",
    emoji: "",
    tipoDeMidia: "",
    legenda: "",
    textoDeExibicao: texto,
    textoCru: texto,
    arquivo: "",
    botoes: [],
    trecho: "",
    remetente: "",
    nomeDoRemetente: "",
    ...parcial,
  });
}

const cliente = (em: string, texto: string, parcial?: Partial<EntradaDeMensagem>) => msg(false, em, texto, parcial);
const conta = (em: string, texto: string, parcial?: Partial<EntradaDeMensagem>) => msg(true, em, texto, parcial);
const agora = (iso: string) => iso as Instante;

describe("situação da conversa: responder", () => {
  const AGORA = agora("2026-11-13T15:00:00Z");

  test("a última mensagem é do cliente: responder, com o começo da espera e a contagem", () => {
    const situacao = situacaoDaConversa(
      [
        cliente("2026-11-13T14:00:00Z", "pode ser amanhã?"),
        cliente("2026-11-13T13:00:00Z", "você viu a proposta?"),
        conta("2026-11-13T12:00:00Z", "mandei a proposta"),
        cliente("2026-11-12T12:00:00Z", "oi"),
      ],
      AGORA,
    );
    expect(situacao).toMatchObject({ tipo: "responder", desde: "2026-11-13T13:00:00Z", novas: 2, em_quarentena: false, mensagens_em_quarentena: [] });
  });
});

describe("situação da conversa: esperando", () => {
  const dela = conta("2026-11-06T15:00:00Z", "mandei a proposta");

  test("o cliente respondeu: vira responder, nunca esperando", () => {
    expect(situacaoDaConversa([cliente("2026-11-09T12:00:00Z", "quero sim, qual o prazo?"), dela], agora("2026-11-11T15:00:00Z"))).toMatchObject({ tipo: "responder" });
  });
});

describe("situação da conversa: mensagem ilegível entre as lidas", () => {
  const AGORA = agora("2026-11-13T15:00:00Z");
  const CHAT_EM = "2026-11-13T14:30:00Z" as Instante;

  test("o que deu para ler já é Responder: fica, com tem_ilegiveis", () => {
    const situacao = situacaoComIlegiveis([cliente("2026-11-13T14:00:00Z", "qual o prazo?"), conta("2026-11-13T12:00:00Z", "oi")], AGORA, false, null, CHAT_EM);
    expect(situacao).toMatchObject({ tipo: "responder", desde: "2026-11-13T14:00:00Z", novas: 1, tem_ilegiveis: true });
  });
});
