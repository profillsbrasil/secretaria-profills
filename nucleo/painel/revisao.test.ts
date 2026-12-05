import { describe, expect, test } from "bun:test";
import type { Instante, MensagemParaLer, RevisaoDaConversa, Trecho } from "../dominio";
import { FRASES_DO_TRECHO, faixaDaRevisao, fraseDaOrigem, trechoNaLeitura } from "./revisao";

const em = (texto: string) => texto as Instante;
const AGORA = new Date("2026-12-05T15:00:00.000Z");
const JID = "5541999990001@s.whatsapp.net";

function trecho(primeira: string, ultima: string): Trecho {
  return { canal: "whatsapp", conversa: JID, primeira: { id: "A", em: em(primeira) }, ultima: { id: "B", em: em(ultima) } };
}

function mensagem(id: string, quando: string): MensagemParaLer {
  return { id, em: em(quando), daConta: false, especie: "texto", midia: null, texto: `CANARIO ${id}`, semTexto: null, sinais: [] };
}

describe("de onde saiu o cartão", () => {
  test("um dia, dois dias do mesmo mês e dois meses, no fuso de Brasília", () => {
    expect(fraseDaOrigem(trecho("2026-12-04T11:00:00.000Z", "2026-12-04T20:00:00.000Z"))).toBe("Conversa do WhatsApp, de 4 de dezembro");
    expect(fraseDaOrigem(trecho("2026-12-03T13:00:00.000Z", "2026-12-04T11:40:00.000Z"))).toBe("Conversa do WhatsApp, de 3 a 4 de dezembro");
    expect(fraseDaOrigem(trecho("2026-11-30T13:00:00.000Z", "2026-12-02T13:00:00.000Z"))).toBe("Conversa do WhatsApp, de 30 de novembro a 2 de dezembro");
  });

  test("a 1h de Brasília ainda é o dia anterior: o UTC não decide o dia", () => {
    expect(fraseDaOrigem(trecho("2026-12-04T04:00:00.000Z", "2026-12-04T12:00:00.000Z"))).toBe("Conversa do WhatsApp, de 4 de dezembro");
    expect(fraseDaOrigem(trecho("2026-12-04T02:00:00.000Z", "2026-12-04T12:00:00.000Z"))).toBe("Conversa do WhatsApp, de 3 a 4 de dezembro");
  });
});

describe("o que a leitura do trecho trouxe", () => {
  const varias = (n: number) => Array.from({ length: n }, (_, i) => mensagem(`M${i}`, "2026-12-04T11:00:00.000Z"));

  test("inteiro: as mensagens falam por si, sem frase", () => {
    expect(trechoNaLeitura({ mensagens: varias(3), ilegiveis: 0 })).toBe("inteiro");
    expect(trechoNaLeitura({ mensagens: [], ilegiveis: 1 })).toBe("inteiro");
    expect(FRASES_DO_TRECHO.inteiro).toBeNull();
  });

  test("cortado: a leitura chegou a 200 itens, contando as ilegíveis, e pode ter ficado mensagem do trecho depois delas", () => {
    expect(trechoNaLeitura({ mensagens: varias(199), ilegiveis: 0 })).toBe("inteiro");
    expect(trechoNaLeitura({ mensagens: varias(199), ilegiveis: 1 })).toBe("cortado");
    expect(trechoNaLeitura({ mensagens: varias(200), ilegiveis: 0 })).toBe("cortado");
    expect(FRASES_DO_TRECHO.cortado).toBe("A Secretária mostra as 200 primeiras mensagens deste trecho. Confira as outras no WhatsApp.");
  });

  test("sumiu: o WhatsApp desta máquina não tem mais nenhuma mensagem do trecho", () => {
    expect(trechoNaLeitura({ mensagens: [], ilegiveis: 0 })).toBe("sumiu");
    expect(FRASES_DO_TRECHO.sumiu).toBe("O WhatsApp desta máquina não tem mais as mensagens deste trecho. Confira no WhatsApp do celular.");
  });
});

describe("a faixa da revisão", () => {
  const revisao = (extra: Partial<RevisaoDaConversa>): RevisaoDaConversa => ({
    revisada_em: em("2026-12-04T12:00:00.000Z"),
    desfecho: "cartao",
    escrita_id: "c1",
    de: { id: "A", em: em("2026-12-03T13:00:00.000Z") },
    ate: { id: "B", em: em("2026-12-04T11:40:00.000Z") },
    ...extra,
  });

  test("cartão na fila: até a última mensagem revisada, e o id para Ver o texto", () => {
    expect(faixaDaRevisao(revisao({}), new Set(["c1"]), AGORA)).toEqual({ texto: "O agente revisou até 4 de dezembro às 8h40. Ele redigiu um cartão, que espera você na Fila de aprovação.", cartao: "c1" });
  });

  test("cartão fora da fila: já decidido, sem botão", () => {
    expect(faixaDaRevisao(revisao({}), new Set(["outro"]), AGORA)).toEqual({ texto: "O agente revisou até 4 de dezembro às 8h40. Você já aprovou ou descartou o cartão que ele redigiu.", cartao: null });
  });

  test("já no CRM", () => {
    expect(faixaDaRevisao(revisao({ desfecho: "ja_no_crm", escrita_id: null }), new Set(), AGORA)).toEqual({ texto: "O agente revisou até 4 de dezembro às 8h40. O atendimento já estava no CRM.", cartao: null });
  });

  test("hoje diz hoje", () => {
    expect(faixaDaRevisao(revisao({ desfecho: "ja_no_crm", escrita_id: null, ate: { id: "B", em: em("2026-12-05T11:40:00.000Z") } }), new Set(), AGORA)?.texto).toBe("O agente revisou até hoje às 8h40. O atendimento já estava no CRM.");
  });

  test("nada a registrar e conversa sem revisão não têm faixa", () => {
    expect(faixaDaRevisao(revisao({ desfecho: "nada_a_registrar", escrita_id: null }), new Set(), AGORA)).toBeNull();
    expect(faixaDaRevisao(null, new Set(["c1"]), AGORA)).toBeNull();
  });
});
