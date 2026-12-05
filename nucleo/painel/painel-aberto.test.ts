import { describe, expect, test } from "bun:test";
import { ESPACO_MINIMO_MS, deveAvisarPainelAberto } from "./painel-aberto";

const AGORA = 1_000_000;

describe("deveAvisarPainelAberto", () => {
  test.each<[string, boolean, number | null, boolean]>([
    ["carregou na frente avisa", true, null, true],
    ["carregou numa aba de fundo espera", false, null, false],
    ["voltou para a aba avisa", true, AGORA - 5 * 60_000, true],
    ["voltou logo depois de outro aviso não repete", true, AGORA - (ESPACO_MINIMO_MS - 1), false],
    ["o minuto com a aba na frente avisa", true, AGORA - 60_000, true],
    ["o minuto com a aba de fundo não avisa", false, AGORA - 60_000, false],
  ])("%s", (_nome, visivel, ultimoAvisoMs, avisa) => {
    expect(deveAvisarPainelAberto({ visivel, ultimoAvisoMs, agoraMs: AGORA })).toBe(avisa);
  });
});
