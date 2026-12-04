import { describe, expect, test } from "bun:test";
import { mesmaGaveta, passoNaLista, type GavetaDoDia } from "./gaveta";

const TAREFA_A: GavetaDoDia = { tipo: "tarefa", id: "a" };
const TAREFA_B: GavetaDoDia = { tipo: "tarefa", id: "b" };
const EMAIL: GavetaDoDia = { tipo: "email", canal: "email", chave: "e-1" };
const QUARENTENA: GavetaDoDia = { tipo: "quarentena", canal: "whatsapp", chave: "+5541999990006" };

describe("Anterior e Próximo da gaveta", () => {
  test("a posição conta de 1 e os vizinhos são os da lista", () => {
    const lista = [TAREFA_A, TAREFA_B, EMAIL];
    expect(passoNaLista(lista, (g) => mesmaGaveta(g, TAREFA_B))).toEqual({ posicao: 2, total: 3, anterior: TAREFA_A, proximo: EMAIL });
  });

  test("no primeiro não há Anterior; no último, não há Próximo", () => {
    const lista = [TAREFA_A, TAREFA_B];
    expect(passoNaLista(lista, (g) => mesmaGaveta(g, TAREFA_A))).toMatchObject({ anterior: null, proximo: TAREFA_B });
    expect(passoNaLista(lista, (g) => mesmaGaveta(g, TAREFA_B))).toMatchObject({ anterior: TAREFA_A, proximo: null });
  });

  test("lista de um item só, ou aberto que saiu da lista: sem navegação", () => {
    expect(passoNaLista([TAREFA_A], (g) => mesmaGaveta(g, TAREFA_A))).toBeNull();
    expect(passoNaLista([TAREFA_A, TAREFA_B], (g) => mesmaGaveta(g, EMAIL))).toBeNull();
  });

  test("a mesma gaveta é o mesmo tipo e o mesmo item", () => {
    expect(mesmaGaveta(TAREFA_A, { tipo: "tarefa", id: "a" })).toBe(true);
    expect(mesmaGaveta(TAREFA_A, { tipo: "cartao", id: "a" })).toBe(false);
    expect(mesmaGaveta(QUARENTENA, { tipo: "escolher", canal: "whatsapp", chave: QUARENTENA.chave })).toBe(false);
    expect(mesmaGaveta(EMAIL, { tipo: "email", canal: "email", chave: "e-2" })).toBe(false);
  });
});
