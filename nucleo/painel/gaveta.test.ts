import { describe, expect, test } from "bun:test";
import { gavetaDoItem, mesmaGaveta, passoNaLista, type GavetaDoDia } from "./gaveta";
import type { ItemDoDia } from "./meu-dia";

const TAREFA_A: GavetaDoDia = { tipo: "tarefa", id: "a" };
const TAREFA_B: GavetaDoDia = { tipo: "tarefa", id: "b" };
const EMAIL: GavetaDoDia = { tipo: "email", canal: "email", chave: "e-1" };
const CONVERSA: GavetaDoDia = { tipo: "conversa", canal: "whatsapp", chave: "+5541999990006" };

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

  test("toda conversa do WhatsApp, em Responder e em Esperando cliente, abre a conversa pelo telefone", () => {
    const conversa = { canal: "whatsapp", conversa: "5541999990006@s.whatsapp.net", telefone: "+5541999990006" };
    for (const tipo of ["responder", "esperando"] as const) {
      const item = { tipo, chave: "c", titulo: "t", apoio: "a", conversa } as unknown as ItemDoDia;
      expect(gavetaDoItem(item)).toEqual(CONVERSA);
    }
  });

  test("a mesma gaveta é o mesmo tipo e o mesmo item", () => {
    expect(mesmaGaveta(TAREFA_A, { tipo: "tarefa", id: "a" })).toBe(true);
    expect(mesmaGaveta(TAREFA_A, { tipo: "cartao", id: "a" })).toBe(false);
    expect(mesmaGaveta(CONVERSA, { tipo: "conversa", canal: "whatsapp", chave: "+5541999990009" })).toBe(false);
    expect(mesmaGaveta(EMAIL, { tipo: "email", canal: "email", chave: "e-2" })).toBe(false);
    expect(mesmaGaveta({ tipo: "ignorados" }, { tipo: "ignorados" })).toBe(true);
    expect(mesmaGaveta({ tipo: "ignorados" }, TAREFA_A)).toBe(false);
  });
});
