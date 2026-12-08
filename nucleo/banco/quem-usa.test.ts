import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textoExterno, type Instante } from "../dominio";
import { abrirBanco, garantirInstalacao, gravarConector, gravarNomeNoCrm, lerNomesGuardados, migrar, PASTA_DO_NUCLEO, type BancoAberto } from "./index";

const T0 = "2026-11-14T12:00:00.000Z" as Instante;
const T1 = "2026-11-14T13:00:00.000Z" as Instante;
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

function bancoNovo(): BancoAberto {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-quem-usa-"));
  pastas.push(pasta);
  const banco = abrirBanco(join(pasta, "secretaria.db"));
  abertos.push(banco);
  migrar(banco.sqlite, { trilha: "nucleo", dirBackups: join(pasta, "backups"), agora: T0, pasta: PASTA_DO_NUCLEO });
  garantirInstalacao(banco, T0);
  return banco;
}

describe("nome de quem usa no banco", () => {

  test("leitura sem nome mantém o nome do CRM, e o CRM desconectado o apaga", () => {
    const banco = bancoNovo();
    gravarNomeNoCrm(banco, textoExterno("Marina Costa"), T0);
    gravarNomeNoCrm(banco, null, T1);
    expect(lerNomesGuardados(banco)).toMatchObject({ doCrm: "Marina Costa", doCrmLidoEm: T1 });

    gravarConector(banco, "crm", { fase: "atencao", problema: { codigo: "crm_conexao_vencida", desde: T1 } }, "teste", T1);
    expect(lerNomesGuardados(banco).doCrm).toBe(textoExterno("Marina Costa"));
    gravarConector(banco, "crm", { fase: "desconectado" }, "teste", T1);
    expect(lerNomesGuardados(banco)).toMatchObject({ doCrm: null, doCrmLidoEm: null });
  });
});
