import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REGRAS_DAS_TRAVAS } from "../escritas";
import { lerTravas } from "./travas";

const pastas: string[] = [];
afterEach(() => {
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

function repoCom(conteudo: string | null): string {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-travas-"));
  pastas.push(pasta);
  if (conteudo !== null) {
    mkdirSync(join(pasta, ".claude"));
    writeFileSync(join(pasta, ".claude", "settings.json"), conteudo);
  }
  return pasta;
}

const deny = REGRAS_DAS_TRAVAS.filter((r) => r.lista === "deny").map((r) => r.regra);
const ask = REGRAS_DAS_TRAVAS.filter((r) => r.lista === "ask").map((r) => r.regra);

describe("as travas lidas do repo", () => {

  test("a cada chamada lê o arquivo de novo: uma regra tirada aparece na hora", () => {
    const repo = repoCom(JSON.stringify({ permissions: { deny, ask } }));
    expect(lerTravas(repo).faltando).toBe(0);
    writeFileSync(join(repo, ".claude", "settings.json"), JSON.stringify({ permissions: { deny: deny.slice(1), ask } }));
    const depois = lerTravas(repo);
    expect(depois.faltando).toBe(1);
    expect(depois.regras.filter((r) => !r.presente)).toEqual([{ lista: "deny", regra: deny[0] as string, presente: false }]);
  });
});
