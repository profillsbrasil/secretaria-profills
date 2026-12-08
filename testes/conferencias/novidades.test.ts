import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PADRAO_DE_VERSAO } from "../../nucleo/atualizacao";

const REPO = join(import.meta.dir, "..", "..");
const PASTA = join(REPO, "novidades");
const VERSAO: string = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version;

describe("novidades de cada versão", () => {
  test("a versão do package.json é X.Y.Z e tem o arquivo de novidades", () => {
    expect(VERSAO).toMatch(PADRAO_DE_VERSAO);
    expect(existsSync(join(PASTA, `${VERSAO}.md`))).toBe(true);
  });
});
