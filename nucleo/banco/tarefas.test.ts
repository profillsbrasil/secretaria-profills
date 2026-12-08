import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Dia, Instante } from "../dominio";
import { criarTarefa, type Contexto } from "../tarefas";
import { backupDoDia, inserirTarefa, lerTarefa, listarTarefas, prepararBanco, type BancoAberto } from "./index";

const AGORA = "2026-11-11T12:00:00.000Z" as Instante;
const HOJE = "2026-11-11" as Dia;
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

function preparar(): { banco: BancoAberto; pasta: string } {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-tarefas-"));
  pastas.push(pasta);
  const banco = prepararBanco({
    caminho: join(pasta, "secretaria.db"),
    caminhoDoVendedor: join(pasta, "meu.db"),
    dirBackups: join(pasta, "backups"),
    pastaDoVendedor: join(pasta, "meu"),
    agora: AGORA,
  });
  abertos.push(banco);
  return { banco, pasta };
}

function contexto(papel: Contexto["papel"] = "painel"): Contexto {
  let n = 0;
  return { papel, agora: AGORA, hoje: HOJE, novoId: () => `t-${papel}-${(n += 1)}` };
}

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

describe("tarefas no banco", () => {

  test("criar de novo com o mesmo id não grava outra tarefa nem repete a nota", () => {
    const { banco } = preparar();
    const id = "6f1c2f0e-9d5b-4c1e-8a57-3b9e0c4d2a11";
    expect(inserirTarefa(banco, criarTarefa({ id, titulo: "Visitar", nota: "primeira" }, contexto()))).toBe(true);
    expect(inserirTarefa(banco, criarTarefa({ id, titulo: "Outro título", nota: "repetida" }, contexto()))).toBe(false);
    expect(listarTarefas(banco).map((t) => [t.id, t.titulo])).toEqual([[id, "Visitar"]]);
    expect(lerTarefa(banco, id)?.notas.map((n) => n.texto)).toEqual(["primeira"]);
  });
});

describe("backup diário", () => {
  const dias = (n: number) => Array.from({ length: n }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}` as Dia);

  test("guarda os 7 mais novos e não toca no backup de migração", () => {
    const { banco, pasta } = preparar();
    const dir = join(pasta, "backups");
    for (const dia of dias(9)) backupDoDia(banco, dir, dia);
    writeFileSync(join(dir, "antes-de-nucleo-0002_tarefas.db"), "");
    const ultimo = backupDoDia(banco, dir, "2026-11-10" as Dia);
    expect(ultimo.removidos).toEqual(["secretaria-2026-11-03.db"]);
    expect(readdirSync(dir).sort()).toEqual([
      "antes-de-nucleo-0002_tarefas.db",
      ...["04", "05", "06", "07", "08", "09", "10"].map((d) => `secretaria-2026-11-${d}.db`),
    ]);
  });

  test("sobra .tmp de uma cópia que caiu é apagada e não impede a próxima", () => {
    const { banco, pasta } = preparar();
    const dir = join(pasta, "backups");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "secretaria-2026-11-11.db.tmp"), "cópia pela metade");
    writeFileSync(join(dir, "secretaria-2026-11-10.db.tmp"), "outra");
    const resultado = backupDoDia(banco, dir, HOJE);
    expect(resultado.criado).toBe(true);
    expect(readdirSync(dir)).toEqual(["secretaria-2026-11-11.db"]);
  });
});
