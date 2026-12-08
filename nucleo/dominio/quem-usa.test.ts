import { describe, expect, test } from "bun:test";
import { TAMANHO_DO_NOME, decidirQuemUsa, iniciaisDe, lerNomeDigitado, textoExterno, type NomesGuardados } from "./index";

const NADA: NomesGuardados = { digitado: null, perguntadoEm: null, doCrm: null, crm: "fora" };

describe("decidirQuemUsa", () => {
  test("o nome digitado vence o do CRM", () => {
    const visao = decidirQuemUsa({ ...NADA, digitado: "Mari", doCrm: textoExterno("Marina Costa"), crm: "lido" });
    expect(visao).toEqual({ quem: { nome: "Mari", iniciais: "M", origem: "vendedor" }, perguntar: false });
  });

  test("do CRM vão à tela só o primeiro nome e as iniciais", () => {
    const visao = decidirQuemUsa({ ...NADA, doCrm: textoExterno("Marina de Souza Costa"), crm: "lido" });
    expect(visao).toEqual({ quem: { nome: "Marina", iniciais: "MC", origem: "crm" }, perguntar: false });
  });
});

describe("iniciaisDe", () => {
  test("uma palavra dá uma letra; mais de uma, a primeira e a última", () => {
    expect(iniciaisDe("marina")).toBe("M");
    expect(iniciaisDe("Ana Paula")).toBe("AP");
    expect(iniciaisDe("  ")).toBe("");
  });
});

describe("lerNomeDigitado", () => {
  test("limpa espaço e caractere de controle, e recusa vazio e longo demais", () => {
    expect(lerNomeDigitado("  Mari\u0007ana  ")).toBe("Mari ana");
    expect(lerNomeDigitado("   ")).toBeNull();
    expect(lerNomeDigitado("a".repeat(TAMANHO_DO_NOME))).toHaveLength(TAMANHO_DO_NOME);
    expect(lerNomeDigitado("a".repeat(TAMANHO_DO_NOME + 1))).toBeNull();
  });
});
