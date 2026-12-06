import { describe, expect, test } from "bun:test";
import { CHAMADA_DURA_MS, PISCA_A_CADA_MS, TITULO_DA_CHAMADA, tituloNaChamada } from "./chamada";

const BASE = "Secretária · Meu dia";

describe("tituloNaChamada", () => {
  test("começa no título de chamada e alterna com o da tela a cada segundo", () => {
    const titulos = [0, PISCA_A_CADA_MS, 2 * PISCA_A_CADA_MS, 3 * PISCA_A_CADA_MS].map((decorridoMs) => tituloNaChamada({ base: BASE, decorridoMs, reduzirMovimento: false }));
    expect(titulos).toEqual([TITULO_DA_CHAMADA, BASE, TITULO_DA_CHAMADA, BASE]);
  });

  test("com movimento reduzido, o título de chamada fica parado, sem piscar", () => {
    const titulos = [0, PISCA_A_CADA_MS, CHAMADA_DURA_MS - 1].map((decorridoMs) => tituloNaChamada({ base: BASE, decorridoMs, reduzirMovimento: true }));
    expect(new Set(titulos)).toEqual(new Set([TITULO_DA_CHAMADA]));
  });

  test.each([false, true])("passada a chamada, volta ao título da tela (movimento reduzido: %p)", (reduzirMovimento) => {
    expect(tituloNaChamada({ base: BASE, decorridoMs: CHAMADA_DURA_MS, reduzirMovimento })).toBe(BASE);
  });

  test("o título de chamada não leva nada da tela nem do vendedor", () => {
    expect(TITULO_DA_CHAMADA).toBe("Secretária está aqui");
  });
});
