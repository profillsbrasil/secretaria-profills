import { describe, expect, test } from "bun:test";
import type { Instante, RevisaoDaConversa } from "../dominio";
import { faixaDaRevisao } from "./revisao";

const em = (texto: string) => texto as Instante;
const AGORA = new Date("2026-12-05T15:00:00.000Z");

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

  test("já no CRM", () => {
    expect(faixaDaRevisao(revisao({ desfecho: "ja_no_crm", escrita_id: null }), new Set(), AGORA)).toEqual({ texto: "O agente revisou até 4 de dezembro às 8h40. O atendimento já estava no CRM.", cartao: null });
  });

  test("nada a registrar e conversa sem revisão não têm faixa", () => {
    expect(faixaDaRevisao(revisao({ desfecho: "nada_a_registrar", escrita_id: null }), new Set(), AGORA)).toBeNull();
    expect(faixaDaRevisao(null, new Set(["c1"]), AGORA)).toBeNull();
  });
});
