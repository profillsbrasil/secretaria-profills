/**
 * A pasta de desenvolvimento (com `.git`) contra a release falsa e um remoto Git local: o que segura o
 * `git pull` e o que acontece antes de o servidor parar. Nenhum caso aqui chega a parar o servidor: o
 * restart de ponta a ponta está em `testes/fluxos/aplicar-pelo-git.test.ts`.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EstadoDaAtualizacao } from "../../nucleo/atualizacao";
import { VERSAO_DO_NUCLEO } from "../../nucleo/servidor";
import { criarRepositorio, git, type RepositorioDeTeste } from "../falsos/git";
import { subirReleaseFalsa, type ReleaseFalsa } from "../falsos/release";
import { subirPalco, type Palco } from "./palco";

setDefaultTimeout(30_000);

const [MAIOR] = VERSAO_DO_NUCLEO.split(".").map(Number) as [number];
const MAIS_NOVA = `${MAIOR + 1}.0.0`;
const pacoteJson = (versao: string) => JSON.stringify({ name: "secretaria-profills", version: versao });

let palco: Palco | null = null;
let release: ReleaseFalsa | null = null;
let repo: RepositorioDeTeste | null = null;

afterEach(async () => {
  await palco?.limpar();
  await release?.parar();
  repo?.limpar();
  palco = release = repo = null;
});

async function subir(versaoNaPasta = VERSAO_DO_NUCLEO, preparar: (r: RepositorioDeTeste) => void = () => {}): Promise<{ p: Palco; r: RepositorioDeTeste }> {
  const rel = (release = await subirReleaseFalsa());
  const r = (repo = criarRepositorio({ "package.json": pacoteJson(versaoNaPasta), "bunfig.toml": '[install]\nauto = "disable"\n' }));
  preparar(r);
  const p = (palco = await subirPalco({ dirRepo: r.pasta }, { versoes: rel.fonte(2_000) }));
  await rel.publicar(MAIS_NOVA);
  return { p, r };
}

type Envelope = { status: number } & ({ ok: true; dados: EstadoDaAtualizacao } | { ok: false; erro: { codigo: string; atual?: EstadoDaAtualizacao } });

async function envelope(resposta: Promise<Response>): Promise<Envelope> {
  const feita = await resposta;
  return { status: feita.status, ...((await feita.json()) as object) } as Envelope;
}

async function estado(p: Palco): Promise<EstadoDaAtualizacao> {
  const lido = await envelope(p.painel("/api/atualizacao"));
  if (!lido.ok) throw new Error(`a API recusou: ${JSON.stringify(lido.erro)}`);
  return lido.dados;
}

const aplicar = (p: Palco) => envelope(p.painel("/api/atualizacao/aplicar", { method: "POST" }));

async function ateFalhar(p: Palco): Promise<{ estado: EstadoDaAtualizacao; textos: string }> {
  expect(await estado(p)).toMatchObject({ fase: "versao_nova", bloqueio: null });
  const eventos = await p.eventosDoPainel();
  try {
    expect(await aplicar(p)).toMatchObject({ status: 200, ok: true, dados: { fase: "atualizando", para: MAIS_NOVA, passo: "baixando" } });
    await eventos.ateTexto('"fase":"falhou"', "a falha pelo SSE");
  } finally {
    eventos.fechar();
  }
  return { estado: await estado(p), textos: eventos.textos.join("") };
}

describe("o que segura o git pull", () => {
  async function bloqueado(p: Palco, motivo: string): Promise<void> {
    const atual = await estado(p);
    expect(atual).toMatchObject({ fase: "versao_nova", impedimento: motivo, bloqueio: { motivo } });
    const lido = await aplicar(p);
    expect(lido.ok ? null : { status: lido.status, codigo: lido.erro.codigo }).toEqual({ status: 409, codigo: "atualizacao_bloqueada" });
  }

  test("árvore limpa, na main e com upstream: nada segura", async () => {
    const { p } = await subir();
    expect(await estado(p)).toMatchObject({ fase: "versao_nova", impedimento: null, bloqueio: null });
  });

  test("arquivo mudado: bloqueada com a explicação das mudanças, e libera quando a árvore volta a ficar limpa", async () => {
    const { p, r } = await subir();
    writeFileSync(join(r.pasta, "package.json"), pacoteJson("0.0.1"));
    await bloqueado(p, "desenvolvimento_com_mudancas");
    const atual = await estado(p);
    expect(atual.fase === "versao_nova" ? atual.bloqueio?.explicacao : null).toBe(
      "Esta pasta tem arquivos mudados que ainda não foram guardados, e a atualização não passa por cima deles. Peça ao seu agente para guardar ou desfazer as mudanças.",
    );
    git(r.pasta, "checkout", "--quiet", "--", "package.json");
    expect(await estado(p)).toMatchObject({ fase: "versao_nova", bloqueio: null });
  });

  test("arquivo novo fora do Git também conta como mudança", async () => {
    const { p, r } = await subir();
    writeFileSync(join(r.pasta, "rascunho.txt"), "x");
    await bloqueado(p, "desenvolvimento_com_mudancas");
  });

  test("outra branch, mesmo seguindo a main do remoto: bloqueada como fora da linha principal", async () => {
    const { p } = await subir(VERSAO_DO_NUCLEO, (r) => git(r.pasta, "checkout", "--quiet", "--track", "-b", "teste", "origin/main"));
    await bloqueado(p, "desenvolvimento_fora_da_branch_padrao");
  });

  test("HEAD solto: bloqueada como fora da linha principal", async () => {
    const { p } = await subir(VERSAO_DO_NUCLEO, (r) => git(r.pasta, "checkout", "--quiet", "--detach"));
    await bloqueado(p, "desenvolvimento_fora_da_branch_padrao");
  });

  test("main sem upstream: bloqueada como pasta sem lugar de onde puxar", async () => {
    const { p } = await subir(VERSAO_DO_NUCLEO, (r) => git(r.pasta, "branch", "--quiet", "--unset-upstream"));
    await bloqueado(p, "desenvolvimento_sem_upstream");
  });
});

describe("antes de parar", () => {
  test("o remoto ainda não tem a versão: o pull roda, e falhou sem reiniciar, sem laço", async () => {
    const { p, r } = await subir();
    r.publicar({ "LEIAME.md": "novo\n" });
    const { estado: fim, textos } = await ateFalhar(p);
    expect(fim).toMatchObject({ fase: "falhou", motivo: "desenvolvimento_sem_a_versao", explicacao: "A versão nova ainda não chegou ao repositório desta pasta. Tente de novo mais tarde.", bloqueio: null });
    expect(readFileSync(join(r.pasta, "LEIAME.md"), "utf8")).toBe("novo\n");
    expect(textos).not.toContain('"passo":"instalando"');
    expect(existsSync(join(r.pasta, ".atualizacao", "andamento.json"))).toBe(false);
    expect((await p.cru("/api/info")).status).toBe(200);
  });

  test("a main local tem commit que o remoto não tem: o merge só avança e recusa", async () => {
    const { p, r } = await subir();
    r.publicar({ "package.json": pacoteJson(MAIS_NOVA) });
    r.commitLocal({ "local.txt": "x\n" });
    const antes = git(r.pasta, "rev-parse", "HEAD");
    const { estado: fim } = await ateFalhar(p);
    expect(fim).toMatchObject({ fase: "falhou", motivo: "desenvolvimento_divergiu" });
    expect(git(r.pasta, "rev-parse", "HEAD")).toBe(antes);
  });

  test("o pull traz a versão: instala na pasta e sobe o atualizador dela; sem ele, o servidor segue no ar", async () => {
    const { p, r } = await subir();
    r.publicar({ "package.json": pacoteJson(MAIS_NOVA) });
    const { estado: fim, textos } = await ateFalhar(p);
    expect(fim).toMatchObject({ fase: "falhou", motivo: "atualizador_nao_comecou" });
    expect(['"passo":"instalando"', '"passo":"reiniciando"'].every((passo) => textos.includes(passo))).toBe(true);
    expect(JSON.parse(readFileSync(join(r.pasta, "package.json"), "utf8"))).toMatchObject({ version: MAIS_NOVA });
    expect(existsSync(join(r.pasta, ".atualizacao", "andamento.json"))).toBe(false);
    expect(git(r.pasta, "status", "--porcelain")).toBe("");
  });

  test("a pasta já tinha a versão e só o processo era antigo: o pull não traz nada e segue para o restart", async () => {
    const { p, r } = await subir(MAIS_NOVA);
    const antes = git(r.pasta, "rev-parse", "HEAD");
    const { estado: fim, textos } = await ateFalhar(p);
    expect(fim).toMatchObject({ fase: "falhou", motivo: "atualizador_nao_comecou" });
    expect(textos).toContain('"passo":"reiniciando"');
    expect(git(r.pasta, "rev-parse", "HEAD")).toBe(antes);
  });
});
