/**
 * Repositórios Git de teste, só locais: um `origem.git` nu, que faz o papel do GitHub, e o clone dele, que é a
 * pasta de desenvolvimento da Secretária. Nenhum teste fala com um remoto de verdade.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** O Git do teste não lê a configuração de quem roda o teste, nem pergunta nada. */
const AMBIENTE = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Teste",
  GIT_AUTHOR_EMAIL: "teste@example.invalid",
  GIT_COMMITTER_NAME: "Teste",
  GIT_COMMITTER_EMAIL: "teste@example.invalid",
};

export function git(pasta: string, ...args: string[]): string {
  const feito = Bun.spawnSync(["git", "-C", pasta, ...args], { env: AMBIENTE, stdout: "pipe", stderr: "pipe" });
  if (feito.exitCode !== 0) throw new Error(`git ${args.join(" ")} saiu com ${feito.exitCode}: ${feito.stderr.toString()}`);
  return feito.stdout.toString().trim();
}

function escrever(pasta: string, arquivos: Readonly<Record<string, string>>): void {
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    mkdirSync(dirname(join(pasta, caminho)), { recursive: true });
    writeFileSync(join(pasta, caminho), conteudo);
  }
}

export interface RepositorioDeTeste {
  /** A pasta de desenvolvimento: clone de `origem`, na `main`, com upstream. */
  readonly pasta: string;
  /** Publica um commit na `main` do remoto, por outro clone, sem tocar na pasta. */
  publicar(arquivos: Readonly<Record<string, string>>, mensagem?: string): void;
  /** Um commit só na pasta, que o remoto não tem. */
  commitLocal(arquivos: Readonly<Record<string, string>>, mensagem?: string): void;
  limpar(): void;
}

/** O `.gitignore` de uma pasta de desenvolvimento: as dependências e a pasta de trabalho da atualização. */
export const GITIGNORE = "node_modules/\n.atualizacao/\n";

export function criarRepositorio(arquivos: Readonly<Record<string, string>>): RepositorioDeTeste {
  const raiz = mkdtempSync(join(tmpdir(), "secretaria-git-"));
  const origem = join(raiz, "origem.git");
  const pasta = join(raiz, "pasta");
  const outro = join(raiz, "outro");
  mkdirSync(origem);
  git(origem, "init", "--quiet", "--bare", "--initial-branch=main");
  mkdirSync(outro);
  git(outro, "init", "--quiet", "--initial-branch=main");
  git(outro, "remote", "add", "origin", origem);
  escrever(outro, { ".gitignore": GITIGNORE, ...arquivos });
  git(outro, "add", "-A");
  git(outro, "commit", "--quiet", "-m", "primeira");
  git(outro, "push", "--quiet", "-u", "origin", "main");
  git(raiz, "clone", "--quiet", origem, pasta);
  // O Git do servidor lê a configuração da máquina: no Windows, o `core.autocrlf` dela trocaria o fim de linha do arquivo puxado.
  git(pasta, "config", "core.autocrlf", "false");
  return {
    pasta,
    publicar(novos, mensagem = "publicada") {
      git(outro, "pull", "--quiet", "--ff-only");
      escrever(outro, novos);
      git(outro, "add", "-A");
      git(outro, "commit", "--quiet", "-m", mensagem);
      git(outro, "push", "--quiet");
    },
    commitLocal(novos, mensagem = "local") {
      escrever(pasta, novos);
      git(pasta, "add", "-A");
      git(pasta, "commit", "--quiet", "-m", mensagem);
    },
    limpar: () => rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
  };
}
