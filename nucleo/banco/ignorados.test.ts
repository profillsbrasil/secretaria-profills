import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textoExterno, type Dia, type Instante, type MarcaDeIgnorado, type TipoDeIgnorado } from "../dominio";
import { apagarCache, gravarCache, ignorarItem, ignoradosValendo, lerCache, prepararBanco, type BancoAberto } from "./index";

const pastas: string[] = [];
const abertos: BancoAberto[] = [];

function banco(): BancoAberto {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-ignorados-"));
  pastas.push(pasta);
  const aberto = prepararBanco({
    caminho: join(pasta, "secretaria.db"),
    caminhoDoVendedor: join(pasta, "meu.db"),
    dirBackups: join(pasta, "backups"),
    pastaDoVendedor: join(pasta, "meu"),
    agora: "2026-11-13T12:00:00.000Z" as Instante,
  });
  abertos.push(aberto);
  return aberto;
}

afterEach(() => {
  for (const aberto of abertos.splice(0)) aberto.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

const marca = (tipo: TipoDeIgnorado, id: number, ate: Dia, extra: Partial<MarcaDeIgnorado> = {}): MarcaDeIgnorado => ({
  tipo,
  id,
  ate,
  nome: textoExterno(`CANARIO ${id}`),
  codigo: null,
  quem: "vendedor",
  motivo: null,
  ...extra,
});

describe("item ignorado no Meu dia", () => {

  test("apagar o cache do CRM não apaga a marca", () => {
    const b = banco();
    const agora = "2026-11-13T12:00:00.000Z" as Instante;
    gravarCache(b, "carteira", "atual", { itens: [] }, agora);
    ignorarItem(b, marca("cliente", 8001, "2026-11-20" as Dia, { quem: "agente", motivo: "Está de férias até dezembro." }), agora);
    apagarCache(b);
    expect(lerCache(b, "carteira", "atual")).toBeNull();
    expect(ignoradosValendo(b, "2026-11-13" as Dia)).toEqual([
      { tipo: "cliente", id: 8001, nome: textoExterno("CANARIO 8001"), codigo: null, quem: "agente", motivo: "Está de férias até dezembro.", ate: "2026-11-20" as Dia },
    ]);
  });
});
