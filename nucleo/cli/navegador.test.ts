import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { programaPadrao } from "./navegador";
const raiz = mkdtempSync(join(tmpdir(), "navegador-"));
afterAll(() => rmSync(raiz, { recursive: true, force: true }));

describe("programa padrão de abrir URL", () => {
  test.each([
    ["linux", ["xdg-open"]],
    ["darwin", ["open"]],
    ["win32", ["rundll32", "url.dll,FileProtocolHandler"]],
  ] as const)("%s usa %p", (plataforma, programa) => {
    expect(programaPadrao(plataforma)).toEqual(programa);
  });
});
