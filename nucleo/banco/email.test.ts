import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerEnderecoEmail, type ContaEmail, type IdContaEmail, type Instante } from "../dominio";
import {
  MigracaoRecusada,
  PASTA_DO_NUCLEO,
  abrirBanco,
  garantirInstalacao,
  gravarEmailPulado,
  inserirContaEmail,
  lerEmailPulado,
  listarContasEmail,
  migrar,
  mudarContaEmail,
  prepararBanco,
  type BancoAberto,
} from "./index";

const AGORA = "2026-11-11T12:00:00.000Z" as Instante;
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

function pastaTemporaria(): string {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-email-banco-"));
  pastas.push(pasta);
  return pasta;
}

function preparar(pasta: string): BancoAberto {
  const banco = prepararBanco({
    caminho: join(pasta, "secretaria.db"),
    caminhoDoVendedor: join(pasta, "meu.db"),
    dirBackups: join(pasta, "backups"),
    pastaDoVendedor: join(pasta, "meu"),
    agora: AGORA,
  });
  abertos.push(banco);
  garantirInstalacao(banco, AGORA);
  return banco;
}

function fechar(banco: BancoAberto): void {
  banco.fechar();
  abertos.splice(abertos.indexOf(banco), 1);
}

function conta(rotulo: string, endereco: string, extra: Partial<ContaEmail> = {}): ContaEmail {
  return {
    id: crypto.randomUUID() as IdContaEmail,
    rotulo,
    provedor: "outro",
    config: { endereco: lerEnderecoEmail(endereco)!, servidor: "imap.exemplo.test", porta: 993, seguranca: "tls" },
    janelaDias: 30,
    ...extra,
  };
}

/** Um banco como o desta versão antes das contas: migrações até a 0003, com a conta única na linha `email`. */
function bancoDaContaUnica(pasta: string, linha: { fase: string; identidade: string | null; config: string | null; codigo?: string; verificado?: string }) {
  const antigas = join(pasta, "migracoes-antigas");
  mkdirSync(antigas, { recursive: true });
  for (const nome of readdirSync(PASTA_DO_NUCLEO).filter((nome) => nome.endsWith(".sql") && nome < "0004")) {
    copyFileSync(join(PASTA_DO_NUCLEO, nome), join(antigas, nome));
  }
  const banco = abrirBanco(join(pasta, "secretaria.db"));
  migrar(banco.sqlite, { trilha: "nucleo", pasta: antigas, dirBackups: join(pasta, "backups"), agora: AGORA });
  banco.sqlite.run(
    "UPDATE conector SET fase = ?, identidade = ?, config = ?, codigo_problema = ?, verificado_em = ?, atualizado_em = ? WHERE id = 'email'",
    [linha.fase, linha.identidade, linha.config, linha.codigo ?? null, linha.verificado ?? null, AGORA],
  );
  banco.sqlite.run("INSERT INTO evento_conector (conector, tipo, detalhe, em) VALUES ('email', 'conectado', '{\"causa\":\"teste_ok\"}', ?)", [AGORA]);
  banco.fechar();
}

const CONFIG_ANTIGA = JSON.stringify({ servidor: "imap.kinghost.net", porta: 993, seguranca: "tls" });

describe("migração da conta única", () => {

  test("a conta em atenção leva o problema; Gmail é reconhecido pelo servidor", () => {
    const pasta = pastaTemporaria();
    const gmail = JSON.stringify({ servidor: "imap.gmail.com", porta: 993, seguranca: "tls" });
    bancoDaContaUnica(pasta, { fase: "atencao", identidade: "nome@gmail.com", config: gmail, codigo: "email_senha_recusada" });
    const [migrada] = listarContasEmail(preparar(pasta));
    expect(migrada).toMatchObject({ conta: { provedor: "gmail" }, estado: { fase: "atencao", problema: { codigo: "email_senha_recusada" } } });
  });

  test("queda no meio da migração não deixa nada pela metade, e a próxima subida termina", () => {
    const pasta = pastaTemporaria();
    bancoDaContaUnica(pasta, { fase: "conectado", identidade: "vendedor@empresa.test", config: CONFIG_ANTIGA, verificado: AGORA });
    // O último comando da migração falha: tudo o que veio antes nela precisa voltar atrás.
    const sabotado = abrirBanco(join(pasta, "secretaria.db"));
    sabotado.sqlite.run("CREATE TRIGGER sabotagem BEFORE DELETE ON conector BEGIN SELECT RAISE(ABORT, 'queda simulada'); END");
    sabotado.fechar();
    expect(() => preparar(pasta)).toThrow(MigracaoRecusada);
    abertos.splice(0);

    const conferir = abrirBanco(join(pasta, "secretaria.db"));
    expect(conferir.sqlite.query("SELECT tag FROM __migracoes_nucleo WHERE tag = '0005_email_conta_unica'").all()).toEqual([]);
    expect(conferir.sqlite.query("SELECT count(*) AS n FROM email_conta").get()).toEqual({ n: 0 });
    expect(conferir.sqlite.query("SELECT count(*) AS n FROM evento_email").get()).toEqual({ n: 0 });
    expect(conferir.sqlite.query("SELECT identidade FROM conector WHERE id = 'email'").get()).toEqual({ identidade: "vendedor@empresa.test" });
    conferir.sqlite.run("DROP TRIGGER sabotagem");
    conferir.fechar();

    const [migrada] = listarContasEmail(preparar(pasta));
    expect(migrada).toMatchObject({ conta: { rotulo: "Profills" }, estado: { fase: "conectado" }, senhaLegada: true });
  });
});

describe("contas de e-mail no banco", () => {

  test("mudar rótulo para um repetido é recusado; a própria conta pode trocar maiúscula", () => {
    const banco = preparar(pastaTemporaria());
    const a = conta("Profills", "a@empresa.test");
    inserirContaEmail(banco, a, AGORA);
    inserirContaEmail(banco, conta("Pessoal", "b@empresa.test"), AGORA);
    expect(mudarContaEmail(banco, a.id, { rotulo: "PESSOAL" }, AGORA)).toMatchObject({ ok: false, erro: { codigo: "email_rotulo_repetido" } });
    expect(mudarContaEmail(banco, a.id, { rotulo: "PROFILLS" }, AGORA).ok).toBe(true);
    expect(mudarContaEmail(banco, crypto.randomUUID() as IdContaEmail, { janelaDias: 60 }, AGORA)).toMatchObject({ ok: false, erro: { codigo: "nao_encontrado" } });
  });

  test("pular é persistido e reversível, só sem conta; adicionar uma conta desfaz o pular", () => {
    const pasta = pastaTemporaria();
    const banco = preparar(pasta);
    expect(gravarEmailPulado(banco, true, AGORA).ok).toBe(true);
    fechar(banco);
    const reaberto = preparar(pasta);
    expect(lerEmailPulado(reaberto)).toBe(true);
    expect(gravarEmailPulado(reaberto, false, AGORA).ok).toBe(true);
    expect(lerEmailPulado(reaberto)).toBe(false);

    gravarEmailPulado(reaberto, true, AGORA);
    inserirContaEmail(reaberto, conta("Profills", "a@empresa.test"), AGORA);
    expect(lerEmailPulado(reaberto)).toBe(false);
    expect(gravarEmailPulado(reaberto, true, AGORA)).toMatchObject({ ok: false, erro: { codigo: "email_pular_com_contas" } });
    expect(lerEmailPulado(reaberto)).toBe(false);
  });
});
