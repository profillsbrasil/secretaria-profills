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

describe("o trecho entre as últimas mensagens lidas", () => {
  const origem = trecho("2026-12-04T11:00:00.000Z", "2026-12-04T11:40:00.000Z");

  test("inteiro: só as mensagens do trecho, os extremos inclusive", () => {
    const lidas = [mensagem("antes", "2026-12-04T10:00:00.000Z"), mensagem("A", "2026-12-04T11:00:00.000Z"), mensagem("meio", "2026-12-04T11:20:00.000Z"), mensagem("B", "2026-12-04T11:40:00.000Z"), mensagem("depois", "2026-12-04T12:00:00.000Z")];
    const visto = trechoNaLeitura(lidas, origem);
    expect(visto.tipo).toBe("inteiro");
    expect("mensagens" in visto ? visto.mensagens.map((m) => m.id) : []).toEqual(["A", "meio", "B"]);
    expect(FRASES_DO_TRECHO.inteiro).toBeNull();
  });

  test("sem o começo: a leitura começa depois da primeira mensagem do trecho", () => {
    const visto = trechoNaLeitura([mensagem("meio", "2026-12-04T11:20:00.000Z"), mensagem("B", "2026-12-04T11:40:00.000Z")], origem);
    expect(visto.tipo).toBe("sem_o_comeco");
    expect("mensagens" in visto ? visto.mensagens.map((m) => m.id) : []).toEqual(["meio", "B"]);
  });

  test("antigo: as lidas são todas depois do trecho, e nenhuma delas aparece no lugar dele", () => {
    expect(trechoNaLeitura([mensagem("nova", "2026-12-05T10:00:00.000Z")], origem)).toEqual({ tipo: "antigo" });
    expect(FRASES_DO_TRECHO.antigo).toBe("As mensagens deste trecho são mais antigas que as 20 últimas da conversa, e a Secretária mostra só as 20 últimas. Confira no WhatsApp.");
  });

  test("sumiu e vazia", () => {
    expect(trechoNaLeitura([mensagem("velha", "2026-12-01T10:00:00.000Z"), mensagem("nova", "2026-12-05T10:00:00.000Z")], origem)).toEqual({ tipo: "sumiu" });
    expect(trechoNaLeitura([], origem)).toEqual({ tipo: "vazia" });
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
