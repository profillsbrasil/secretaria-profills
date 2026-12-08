import { describe, expect, test } from "bun:test";
import {
  ENDERECO_DA_ULTIMA_VERSAO,
  assinarManifesto,
  conferirVersaoPublicada,
  enderecoDoPacote,
  escreverManifesto,
  gerarParDeChaves,
  type ChavePublica,
} from "./index";

const SHA256 = "ab".repeat(32);

function manifestoDa(versao: string, tag?: string): string {
  return escreverManifesto({
    versao,
    data: "2026-11-20",
    bunMinimo: "1.4.4",
    sha256: SHA256,
    bytes: 2_300_000,
    oQueMuda: ["O painel avisa quando tem versão nova da Secretária."],
    ...(tag === undefined ? {} : { tag }),
  });
}

async function bancada() {
  const ativa = await gerarParDeChaves();
  const reserva = await gerarParDeChaves();
  const chaves: ChavePublica[] = [
    { papel: "ativa", publica: ativa.publica },
    { papel: "reserva", publica: reserva.publica },
  ];
  return { ativa, reserva, chaves };
}

describe("envelope da versão", () => {
  test("o endereço da última versão é o do repo da Profills", () => {
    expect(ENDERECO_DA_ULTIMA_VERSAO).toBe("https://github.com/profillsbrasil/secretaria-profills/releases/latest/download/versao.json");
    expect(enderecoDoPacote("0.2.0")).toBe(
      "https://github.com/profillsbrasil/secretaria-profills/releases/download/v0.2.0/secretaria-0.2.0.tar.gz",
    );
  });

  test.each([
    ["outro repo", (texto: string) => texto.replace("profillsbrasil/secretaria-profills", "outro/secretaria-profills")],
    ["outro site", (texto: string) => texto.replace("https://github.com/", "https://github.com.exemplo.com.br/")],
    ["pacote de outra versão", (texto: string) => texto.replace("download/v0.2.0/", "download/v0.1.9/")],
    ["http", (texto: string) => texto.replace("https://", "http://")],
  ])("manifesto bem assinado com a URL de %s é recusado", async (_nome, trocar) => {
    const { ativa, chaves } = await bancada();
    const envelope = await assinarManifesto(trocar(manifestoDa("0.2.0")), ativa.privada);
    expect(await conferirVersaoPublicada(envelope, { instalada: "0.1.0", chaves })).toMatchObject({
      ok: false,
      motivo: "endereco_fora_do_canonico",
    });
  });

  test.each([
    ["versão fora do formato", (m: Record<string, unknown>) => ({ ...m, versao: "0.2" })],
    ["formato de manifesto que esta versão não conhece", (m: Record<string, unknown>) => ({ ...m, v: 2 })],
    ["sha256 curto", (m: Record<string, unknown>) => ({ ...m, pacote: { ...(m.pacote as object), sha256: "abc" } })],
    ["tamanho zero", (m: Record<string, unknown>) => ({ ...m, pacote: { ...(m.pacote as object), bytes: 0 } })],
    ["novidades que não são lista de frases", (m: Record<string, unknown>) => ({ ...m, oQueMuda: "tudo" })],
    ["frase longa demais", (m: Record<string, unknown>) => ({ ...m, oQueMuda: ["x".repeat(141)] })],
  ])("manifesto bem assinado com %s é recusado", async (_nome, mudar) => {
    const { ativa, chaves } = await bancada();
    const manifesto = JSON.stringify(mudar(JSON.parse(manifestoDa("0.2.0")) as Record<string, unknown>));
    const envelope = await assinarManifesto(manifesto, ativa.privada);
    expect(await conferirVersaoPublicada(envelope, { instalada: "0.1.0", chaves })).toMatchObject({ ok: false, motivo: "manifesto_invalido" });
  });
});
