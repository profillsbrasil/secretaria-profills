import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Instante, Transcricao } from "../dominio";
import { apagarChaveDeTranscricao, gravarChaveDeTranscricao, gravarTranscricao, lerChaveDeTranscricao, lerTranscricao, lerTranscricoes, prepararBanco, type BancoAberto } from "./index";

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

const CONVERSA = "5541999990001@s.whatsapp.net";
const transcricao = (id: string, texto = "bom dia, pode me ligar?"): Transcricao => ({
  canal: "whatsapp",
  conversa: CONVERSA,
  id,
  texto,
  idioma: "pt",
  duracaoS: 4.6,
  modelo: "grok-voice-transcribe-2.0",
  transcritaEm: T0,
});

describe("transcrições guardadas", () => {
  test("a segunda gravação do mesmo áudio não muda a primeira", () => {
    const banco = preparar();
    expect(gravarTranscricao(banco, transcricao("A1"))).toMatchObject({ id: "A1", texto: "bom dia, pode me ligar?", duracaoS: 5 });
    expect(gravarTranscricao(banco, { ...transcricao("A1", "outro texto"), transcritaEm: T1 })).toMatchObject({ texto: "bom dia, pode me ligar?", transcritaEm: T0 });
    expect(lerTranscricao(banco, CONVERSA, "A1")?.texto).toBe("bom dia, pode me ligar?");
    expect(lerTranscricao(banco, CONVERSA, "A2")).toBeNull();
  });

  test("lê as guardadas de uma lista de mensagens, de mais de uma conversa", () => {
    const banco = preparar();
    gravarTranscricao(banco, transcricao("A1"));
    gravarTranscricao(banco, { ...transcricao("B1"), conversa: "5541999990002@s.whatsapp.net" });
    const lidas = lerTranscricoes(banco, [
      { conversa: CONVERSA, id: "A1" },
      { conversa: CONVERSA, id: "A9" },
      { conversa: "5541999990002@s.whatsapp.net", id: "B1" },
    ]);
    expect(lidas.map((lida) => lida.id).sort()).toEqual(["A1", "B1"]);
  });

  test("o CHECK recusa canal, conversa e duração fora da regra", () => {
    const banco = preparar();
    const inserir = (canal: string, conversa: string, duracao: number) =>
      banco.sqlite.run(`INSERT INTO transcricao VALUES ('${canal}', '${conversa}', 'X1', 't', 'pt', ${duracao}, 'm', '${T0}')`);
    expect(() => inserir("email", CONVERSA, 1)).toThrow();
    expect(() => inserir("whatsapp", "", 1)).toThrow();
    expect(() => inserir("whatsapp", CONVERSA, -1)).toThrow();
  });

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
