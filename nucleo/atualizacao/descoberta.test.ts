import { describe, expect, test } from "bun:test";
import type { Instante } from "../dominio";
import {
  INTERVALO_DAS_CONFERENCIAS_MS,
  assinarManifesto,
  deveBuscar,
  escreverManifesto,
  estadoDaAtualizacao,
  gerarParDeChaves,
  lerConferenciaGuardada,
  lerResposta,
  type ChavePublica,
  type Conferencia,
  type VersaoPublicada,
} from "./index";

const AGORA = "2026-11-14T12:00:00.000Z" as Instante;
const INSTALACAO = { instalada: "0.1.0", bun: "1.4.4", pasta: { tipo: "pacote" } } as const;
const NOVA: VersaoPublicada = { versao: "0.2.0", data: "2026-11-20", bunMinimo: "1.4.4", oQueMuda: ["O painel avisa quando tem versão nova da Secretária."] };

function depois(ms: number): Instante {
  return new Date(Date.parse(AGORA) + ms).toISOString() as Instante;
}

async function assinada(versao: string, opcoes: { readonly bunMinimo?: string } = {}) {
  const par = await gerarParDeChaves();
  const chaves: ChavePublica[] = [{ papel: "ativa", publica: par.publica }];
  const manifesto = escreverManifesto({
    versao,
    data: "2026-11-20",
    bunMinimo: opcoes.bunMinimo ?? "1.4.4",
    sha256: "ab".repeat(32),
    bytes: 2_300_000,
    oQueMuda: NOVA.oQueMuda,
  });
  return { chaves, envelope: await assinarManifesto(manifesto, par.privada) };
}

describe("lerResposta: o que a busca do versao.json vira", () => {

  test.each(["0.1.0", "0.0.9"])("versão %s, igual ou menor que a instalada, vira nada_novo sem aviso", async (versao) => {
    const { chaves, envelope } = await assinada(versao);
    expect(await lerResposta({ tipo: "http", status: 200, corpo: envelope }, { instalada: "0.1.0", chaves })).toEqual({ resultado: { tipo: "nada_novo" }, aviso: null });
  });

  test("corpo que não é envelope vira nada_novo com envelope_invalido", async () => {
    expect(await lerResposta({ tipo: "http", status: 200, corpo: "<html>" }, { instalada: "0.1.0", chaves: [] })).toEqual({ resultado: { tipo: "nada_novo" }, aviso: "envelope_invalido" });
  });

  test("404 é repo sem versão publicada: nada_novo, com aviso próprio", async () => {
    expect(await lerResposta({ tipo: "http", status: 404, corpo: "" }, { instalada: "0.1.0", chaves: [] })).toEqual({ resultado: { tipo: "nada_novo" }, aviso: "sem_versao_publicada" });
  });

  test.each([403, 429])("%i é o GitHub recusando por limite", async (status) => {
    expect(await lerResposta({ tipo: "http", status, corpo: "" }, { instalada: "0.1.0", chaves: [] })).toEqual({ resultado: { tipo: "recusada_pelo_github" }, aviso: `http_${status}` });
  });

  test.each([500, 502, 410])("%i conta como sem resposta", async (status) => {
    expect(await lerResposta({ tipo: "http", status, corpo: "" }, { instalada: "0.1.0", chaves: [] })).toEqual({ resultado: { tipo: "sem_resposta" }, aviso: `http_${status}` });
  });

  test("rede fora ou prazo vencido é sem_resposta, sem aviso", async () => {
    expect(await lerResposta({ tipo: "sem_resposta" }, { instalada: "0.1.0", chaves: [] })).toEqual({ resultado: { tipo: "sem_resposta" }, aviso: null });
  });
});

describe("deveBuscar: quando a abertura do painel busca", () => {
  test("nunca conferida: busca", () => {
    expect(deveBuscar(null, AGORA)).toBe(true);
  });

  test.each([
    ["versao_nova", { tipo: "versao_nova", publicada: NOVA }],
    ["nada_novo", { tipo: "nada_novo" }],
    ["recusada_pelo_github", { tipo: "recusada_pelo_github" }],
  ] as const)("%s: só depois de 6 horas", (_nome, resultado) => {
    const ultima: Conferencia = { em: AGORA, resultado };
    expect(deveBuscar(ultima, depois(1))).toBe(false);
    expect(deveBuscar(ultima, depois(INTERVALO_DAS_CONFERENCIAS_MS - 1))).toBe(false);
    expect(deveBuscar(ultima, depois(INTERVALO_DAS_CONFERENCIAS_MS))).toBe(true);
  });

  test("sem resposta: a próxima abertura já tenta de novo", () => {
    expect(deveBuscar({ em: AGORA, resultado: { tipo: "sem_resposta" } }, depois(1))).toBe(true);
  });
});

describe("estadoDaAtualizacao: o que a API entrega", () => {
  test("sem conferência guardada: nao_conferida", () => {
    expect(estadoDaAtualizacao(null, INSTALACAO)).toEqual({ fase: "nao_conferida", instalada: "0.1.0" });
  });

  test("a versão guardada já instalada depois de atualizar: em_dia", () => {
    expect(estadoDaAtualizacao({ em: AGORA, resultado: { tipo: "versao_nova", publicada: NOVA } }, { ...INSTALACAO, instalada: "0.2.0" })).toEqual({
      fase: "em_dia",
      instalada: "0.2.0",
      conferidaEm: AGORA,
    });
  });

  test.each([["sem_resposta"], ["recusada_pelo_github"]] as const)("%s: sem_internet, com a hora da tentativa", (tipo) => {
    expect(estadoDaAtualizacao({ em: AGORA, resultado: { tipo } }, INSTALACAO)).toEqual({ fase: "sem_internet", instalada: "0.1.0", tentadaEm: AGORA });
  });
});

describe("lerConferenciaGuardada: a linha do banco volta como conferência", () => {

  test.each(['{"tipo":"outro"}', "não é json", '{"tipo":"versao_nova","publicada":{"versao":1}}', "null"])("%s guardado vira nunca conferida", (texto) => {
    expect(lerConferenciaGuardada(AGORA, texto)).toBeNull();
  });
});
