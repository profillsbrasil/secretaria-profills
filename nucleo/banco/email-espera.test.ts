import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chaveDoServidor, type Instante } from "../dominio";
import { apagarEsperaDoServidor, gravarEsperaDoServidor, lerEsperasDosServidores, prepararBanco, type BancoAberto } from "./index";

const AGORA = "2026-12-03T12:00:00.000Z" as Instante;
const DAQUI_A_2_MIN = "2026-12-03T12:02:00.000Z" as Instante;
const DAQUI_A_15_MIN = "2026-12-03T12:15:00.000Z" as Instante;
const KINGHOST = chaveDoServidor({ servidor: "imap.kinghost.net", porta: 993 });
const GMAIL = chaveDoServidor({ servidor: "imap.gmail.com", porta: 993 });
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

function abrir(pasta: string): BancoAberto {
  const banco = prepararBanco({ caminho: join(pasta, "secretaria.db"), caminhoDoVendedor: join(pasta, "meu.db"), dirBackups: join(pasta, "backups"), pastaDoVendedor: join(pasta, "meu"), agora: AGORA });
  abertos.push(banco);
  return banco;
}

describe("espera dos servidores de e-mail", () => {
  test("grava, aumenta e apaga por servidor, e sobrevive a fechar o banco", () => {
    const pasta = mkdtempSync(join(tmpdir(), "secretaria-espera-"));
    pastas.push(pasta);
    const banco = abrir(pasta);
    expect(lerEsperasDosServidores(banco).size).toBe(0);

    gravarEsperaDoServidor(banco, KINGHOST, { falhas: 1, ate: DAQUI_A_2_MIN });
    gravarEsperaDoServidor(banco, GMAIL, { falhas: 1, ate: DAQUI_A_2_MIN });
    gravarEsperaDoServidor(banco, KINGHOST, { falhas: 2, ate: DAQUI_A_15_MIN });
    banco.fechar();
    abertos.splice(0);

    const reaberto = abrir(pasta);
    expect(lerEsperasDosServidores(reaberto)).toEqual(
      new Map([
        [KINGHOST, { falhas: 2, ate: DAQUI_A_15_MIN }],
        [GMAIL, { falhas: 1, ate: DAQUI_A_2_MIN }],
      ]),
    );
    apagarEsperaDoServidor(reaberto, KINGHOST);
    expect([...lerEsperasDosServidores(reaberto).keys()]).toEqual([GMAIL]);
  });

  test("o CHECK recusa espera sem falha", () => {
    const pasta = mkdtempSync(join(tmpdir(), "secretaria-espera-"));
    pastas.push(pasta);
    const banco = abrir(pasta);
    expect(() => banco.sqlite.run("INSERT INTO email_servidor_espera (servidor, falhas, ate) VALUES ('x:1', 0, 'a')")).toThrow();
  });
});
