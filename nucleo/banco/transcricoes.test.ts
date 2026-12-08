import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Instante } from "../dominio";
import { apagarChaveDeTranscricao, gravarChaveDeTranscricao, lerChaveDeTranscricao, prepararBanco, type BancoAberto } from "./index";

const T0 = "2026-12-07T12:00:00.000Z" as Instante;
const T1 = "2026-12-07T13:00:00.000Z" as Instante;
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

function preparar(): BancoAberto {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-transcricoes-"));
  pastas.push(pasta);
  const banco = prepararBanco({ caminho: join(pasta, "secretaria.db"), caminhoDoVendedor: join(pasta, "meu.db"), dirBackups: join(pasta, "backups"), pastaDoVendedor: join(pasta, "meu"), agora: T0 });
  abertos.push(banco);
  return banco;
}

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

describe("transcrições guardadas", () => {

  test("a chave: sem linha é sem chave; gravar de novo troca; apagar volta a sem chave", () => {
    const banco = preparar();
    expect(lerChaveDeTranscricao(banco)).toEqual({ fase: "sem_chave" });
    gravarChaveDeTranscricao(banco, "ABCD", T0);
    gravarChaveDeTranscricao(banco, "WXYZ", T1);
    expect(lerChaveDeTranscricao(banco)).toEqual({ fase: "com_chave", final: "WXYZ", adicionadaEm: T1 });
    apagarChaveDeTranscricao(banco);
    apagarChaveDeTranscricao(banco);
    expect(lerChaveDeTranscricao(banco)).toEqual({ fase: "sem_chave" });
    expect(() => banco.sqlite.run(`INSERT INTO chave_de_transcricao VALUES (2, 'ABCD', '${T0}')`)).toThrow();
  });
});
