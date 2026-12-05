import { describe, expect, test } from "bun:test";
import { COLUNAS, gradeDaLista } from "./colunas";
import { BLOCOS } from "./meu-dia";

describe("colunas das listas", () => {
  test("todo bloco do Meu dia tem as colunas dele, e a grade leva uma trilha a mais, a das ações, no fim", () => {
    for (const { id } of BLOCOS) {
      const trilhas = gradeDaLista(id).split(/ (?![^(]*\))/);
      expect(trilhas).toHaveLength(COLUNAS[id].length + 1);
      expect(trilhas.at(-1)).toBe("auto");
    }
  });

  test("as três listas de tarefas têm as mesmas colunas", () => {
    expect(COLUNAS["fazer-hoje"].map((coluna) => coluna.titulo)).toEqual(["Tarefa", "Cliente", "Prazo"]);
    expect(COLUNAS["sem-data"]).toBe(COLUNAS.tarefas);
    expect(COLUNAS["fazer-hoje"]).toBe(COLUNAS.tarefas);
  });
});
