import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHAVES_PUBLICAS } from "../../nucleo/atualizacao";
import { ARQUIVO_DO_SCRIPT, ESQUELETO_DE_MEU, instaladorEmbutido, montarInstalador } from "../../nucleo/atualizacao/script";
import pacote from "../../package.json";

const REPO = join(import.meta.dir, "..", "..");
const FIXADA = pacote.packageManager.replace("bun@", "");
const lerScript = (tipo: "sh" | "ps1") => readFileSync(join(REPO, ARQUIVO_DO_SCRIPT[tipo]), "utf8");

describe("scripts de entrada", () => {
  test("a versão do Bun nos dois scripts é a do package.json", () => {
    expect(pacote.engines.bun).toBe(`>=${FIXADA}`);
    expect(lerScript("sh")).toContain(`BUN_VERSAO="${FIXADA}"`);
    expect(lerScript("ps1")).toContain(`$BunVersao = "${FIXADA}"`);
  });

  test("o instalador embutido nos dois scripts é o que nucleo/atualizacao monta agora (rode bun nucleo/atualizacao/script.ts)", async () => {
    const montado = await montarInstalador(REPO);
    expect(montado.length).toBeGreaterThan(1_000);
    expect(instaladorEmbutido(lerScript("sh"), "sh")).toBe(montado);
    expect(instaladorEmbutido(lerScript("ps1"), "ps1")).toBe(montado);
  });

  test("o instalador embutido aceita as chaves públicas do código e nenhuma outra", () => {
    const embutidas = [...instaladorEmbutido(lerScript("sh"), "sh").matchAll(/publica: "([A-Za-z0-9+/]{43}=)"/g)].map((casamento) => casamento[1]);
    expect(embutidas.sort()).toEqual(CHAVES_PUBLICAS.map(({ publica }) => publica).sort());
  });

  test("o esqueleto de meu/ que a instalação cria é o meu/ versionado", () => {
    const versionados = Bun.spawnSync(["git", "ls-files", "meu"], { cwd: REPO }).stdout.toString().trim().split("\n");
    expect(versionados.map((caminho) => caminho.slice("meu/".length)).sort()).toEqual([...ESQUELETO_DE_MEU].sort());
  });
});
