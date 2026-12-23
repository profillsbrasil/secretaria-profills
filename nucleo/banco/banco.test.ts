import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONECTORES_UNICOS, type Instante } from "../dominio";
import {
  BancoEmUso,
  MigracaoRecusada,
  PASTA_DO_NUCLEO,
  abrirBanco,
  lerMigracoes,
  migrar,
  prepararBanco,
  type BancoAberto,
} from "./index";

const AGORA = "2026-11-11T12:00:00.000Z" as Instante;
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

function pastaTemporaria(): string {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-banco-"));
  pastas.push(pasta);
  return pasta;
}

function preparar(pasta: string, pastaDoVendedor = join(pasta, "meu")): BancoAberto {
  const banco = prepararBanco({ caminho: join(pasta, "secretaria.db"), caminhoDoVendedor: join(pasta, "meu.db"), dirBackups: join(pasta, "backups"), pastaDoVendedor, agora: AGORA });
  abertos.push(banco);
  return banco;
}

function migracaoDoVendedor(pasta: string, nome: string, sql: string): string {
  const dir = join(pasta, "meu");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, nome), sql);
  return dir;
}

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

describe("índices", () => {
  // Sem o índice, ler as filhas de uma linha varre a tabela inteira: o Meu dia ficava mais lento a cada cartão decidido.
  test("toda chave estrangeira do núcleo tem um índice que começa por ela", () => {
    const { sqlite } = preparar(pastaTemporaria());
    const chaves = sqlite
      .query<{ tabela: string; coluna: string }, []>(`SELECT t.name AS tabela, f."from" AS coluna FROM sqlite_master t, pragma_foreign_key_list(t.name) f WHERE t.type = 'table'`)
      .all();
    const indexadas = new Set(
      sqlite
        .query<{ chave: string }, []>("SELECT t.name || '.' || c.name AS chave FROM sqlite_master t, pragma_index_list(t.name) i, pragma_index_info(i.name) c WHERE t.type = 'table' AND i.partial = 0 AND c.seqno = 0")
        .all()
        .map((linha) => linha.chave),
    );
    const nomes = chaves.map(({ tabela, coluna }) => `${tabela}.${coluna}`);
    expect(nomes).toContain("decisao.escrita_id");
    expect(nomes.filter((nome) => !indexadas.has(nome))).toEqual([]);
  });
});

describe("migrações", () => {

  test("banco novo não ganha backup e migração pendente num banco existente ganha", () => {
    const pasta = pastaTemporaria();
    const nucleo = join(pasta, "nucleo-migracoes");
    cpSync(PASTA_DO_NUCLEO, nucleo, { recursive: true });
    const banco = abrirBanco(join(pasta, "secretaria.db"));
    abertos.push(banco);
    const opcoes = { trilha: "nucleo" as const, pasta: nucleo, dirBackups: join(pasta, "backups"), agora: AGORA };
    expect(migrar(banco.sqlite, opcoes).backup).toBeNull();

    writeFileSync(join(nucleo, "0002_extra.sql"), "CREATE TABLE extra (x INTEGER);");
    const resultado = migrar(banco.sqlite, opcoes);
    expect(resultado.aplicadas).toEqual(["0002_extra"]);
    expect(resultado.backup).toBe(join(pasta, "backups", "antes-de-nucleo-0002_extra.db"));
    const copia = new Database(resultado.backup as string, { readonly: true });
    expect(copia.query("SELECT name FROM sqlite_master WHERE name = 'extra'").get()).toBeNull();
    expect(copia.query("SELECT count(*) AS n FROM conector").get()).toEqual({ n: 2 });
    copia.close();
  });

  test("o backup é escrito num .tmp e só ganha o nome final depois de pronto", () => {
    const pasta = pastaTemporaria();
    const nucleo = join(pasta, "nucleo-migracoes");
    cpSync(PASTA_DO_NUCLEO, nucleo, { recursive: true });
    const banco = abrirBanco(join(pasta, "secretaria.db"));
    abertos.push(banco);
    const opcoes = { trilha: "nucleo" as const, pasta: nucleo, dirBackups: join(pasta, "backups"), agora: AGORA };
    migrar(banco.sqlite, opcoes);
    writeFileSync(join(nucleo, "0002_extra.sql"), "CREATE TABLE extra (x INTEGER);");
    const final = join(pasta, "backups", "antes-de-nucleo-0002_extra.db");
    // Sobra de uma cópia que caiu no meio: não é um backup e não pode impedir o próximo.
    mkdirSync(join(pasta, "backups"), { recursive: true });
    writeFileSync(`${final}.tmp`, "cópia pela metade");

    const destinos: { readonly destino: unknown; readonly finalJaExistia: boolean }[] = [];
    const espiao = new Proxy(banco.sqlite, {
      get(alvo, nome) {
        if (nome === "run") {
          return (sql: string, parametros?: unknown[]) => {
            if (sql.startsWith("VACUUM INTO")) destinos.push({ destino: parametros?.[0], finalJaExistia: existsSync(final) });
            return parametros === undefined ? alvo.run(sql) : alvo.run(sql, parametros as never);
          };
        }
        const valor: unknown = Reflect.get(alvo, nome, alvo);
        return typeof valor === "function" ? valor.bind(alvo) : valor;
      },
    });

    expect(migrar(espiao, opcoes).backup).toBe(final);
    expect(destinos).toEqual([{ destino: `${final}.tmp`, finalJaExistia: false }]);
    expect(existsSync(`${final}.tmp`)).toBe(false);
    const copia = new Database(final, { readonly: true });
    expect(copia.query("SELECT count(*) AS n FROM conector").get()).toEqual({ n: 2 });
    copia.close();
  });

  test("o mesmo arquivo com fim de linha do Windows não conta como migração mudada", () => {
    const pasta = pastaTemporaria();
    const sql = "CREATE TABLE visitas (\n  id INTEGER PRIMARY KEY\n);\n";
    const meu = migracaoDoVendedor(pasta, "0000_visitas.sql", sql);
    preparar(pasta, meu).fechar();
    abertos.pop();
    writeFileSync(join(meu, "0000_visitas.sql"), sql.replaceAll("\n", "\r\n"));
    expect(lerMigracoes(meu).map(({ sha256 }) => sha256)).toEqual([new Bun.CryptoHasher("sha256").update(sql).digest("hex")]);
    expect(() => preparar(pasta, meu)).not.toThrow();
  });

  test.each([
    ["dado do núcleo, seguido de uma tabela boa", "UPDATE conector SET identidade = 'trocada' WHERE id = 'whatsapp'; CREATE TABLE meu_a (x);"],
    ["tabela do núcleo", "ALTER TABLE conector ADD COLUMN apelido TEXT;"],
    ["índice numa tabela do núcleo", "CREATE INDEX meu_por_fase ON conector (fase);"],
    ["o arquivo do núcleo por ATTACH", "ATTACH DATABASE '$NUCLEO' AS n; UPDATE n.conector SET identidade = 'trocada';"],
    ["o arquivo do núcleo por ATTACH fora da transação", "COMMIT; ATTACH DATABASE '$NUCLEO' AS n; UPDATE n.conector SET identidade = 'trocada'; BEGIN;"],
    ["outro arquivo por attach em minúsculas", "CREATE TABLE meu_a (x); attach database '$OUTRO' as o; CREATE TABLE o.t (x);"],
  ])("a migração do vendedor não alcança %s", (_nome, sql) => {
    const pasta = pastaTemporaria();
    const outro = join(pasta, "outro.db");
    const meu = migracaoDoVendedor(pasta, "0000_vendedor.sql", sql.replace("$NUCLEO", join(pasta, "secretaria.db")).replace("$OUTRO", outro));
    expect(() => preparar(pasta, meu)).toThrow(MigracaoRecusada);
    expect(existsSync(outro)).toBe(false);

    const banco = abrirBanco(join(pasta, "secretaria.db"));
    abertos.push(banco);
    expect(banco.sqlite.query("SELECT id, identidade FROM conector ORDER BY id").all()).toEqual(
      [...CONECTORES_UNICOS].sort().map((id) => ({ id, identidade: null })),
    );
    expect(banco.sqlite.query<{ name: string }, []>("PRAGMA table_info(conector)").all().map((c) => c.name)).not.toContain("apelido");
    expect(banco.sqlite.query("SELECT name FROM sqlite_master WHERE name LIKE 'meu\\_%' ESCAPE '\\'").all()).toEqual([]);
    const doVendedor = new Database(join(pasta, "meu.db"), { readonly: true });
    expect(doVendedor.query("SELECT name FROM sqlite_master WHERE name = 'meu_a'").all()).toEqual([]);
    expect(doVendedor.query("SELECT count(*) AS n FROM __migracoes_meu").get()).toEqual({ n: 0 });
    doVendedor.close();
  });
});

describe("escritor único", () => {
  test("segundo processo que abre o banco recebe BancoEmUso", () => {
    const pasta = pastaTemporaria();
    const caminho = join(pasta, "secretaria.db");
    const primeiro = abrirBanco(caminho);
    const filho = Bun.spawnSync([
      process.execPath,
      "-e",
      `import { abrirBanco } from ${JSON.stringify(join(import.meta.dir, "abrir.ts"))};
       try { abrirBanco(${JSON.stringify(caminho)}); console.log("abriu"); } catch (e) { console.log(e.name); }`,
    ]);
    primeiro.fechar();
    expect(filho.stdout.toString().trim()).toBe("BancoEmUso");
    expect(() => abrirBanco(caminho).fechar()).not.toThrow();
  });

  test("segunda conexão no mesmo processo também é recusada", () => {
    const pasta = pastaTemporaria();
    const caminho = join(pasta, "secretaria.db");
    abertos.push(abrirBanco(caminho));
    expect(() => abrirBanco(caminho)).toThrow(BancoEmUso);
  });
});
