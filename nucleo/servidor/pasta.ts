import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ImpedimentoDoGit, ModoDaPasta } from "../atualizacao";
import type { Supervisor } from "../processos";

/** Cada leitura do Git é local e curta. */
const PRAZO_DA_LEITURA_MS = 15_000;
/** O `git fetch` fala com o remoto: o mesmo prazo do pacote seria longo demais para um repositório. */
const PRAZO_DO_FETCH_MS = 3 * 60_000;
const PRAZO_DO_MERGE_MS = 60_000;

/**
 * O Git nunca pergunta nada: sem terminal, uma pergunta de senha seguraria o processo até o prazo. E a leitura
 * não toma o `index.lock` (`GIT_OPTIONAL_LOCKS=0`): um `git status` encerrado no meio, quando o servidor para,
 * deixaria a trava para trás e barraria o Git de quem desenvolve na pasta.
 */
const AMBIENTE_DO_GIT = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" } as const;

export type Puxado = { readonly ok: true } | { readonly ok: false; readonly motivo: "sem_internet" | "desenvolvimento_divergiu"; readonly detalhe: string };

/**
 * A pasta da instalação. Sem `.git` ela se atualiza pelo pacote. Com `.git`, pelo `git pull`, só quando a
 * árvore está limpa, na branch padrão do remoto e com upstream: o resto vira um impedimento com explicação.
 */
export interface PastaDaInstalacao {
  /** O modo pela última conferência, sem rodar nada. */
  modo(): ModoDaPasta;
  /** Relê o Git. Sem `.git`, nunca roda nada. Quando duas leituras se cruzam, a guardada é a da que começou por último. */
  conferir(): Promise<ModoDaPasta>;
  /** `git fetch` e `git merge --ff-only` do upstream: o `git pull --ff-only` com a falha da rede separada da recusa. */
  puxar(): Promise<Puxado>;
}

export function criarPastaDaInstalacao(deps: { readonly dirRepo: string; readonly supervisor: Pick<Supervisor, "executar"> }): PastaDaInstalacao {
  const deGit = existsSync(join(deps.dirRepo, ".git"));
  // Até a primeira leitura, a pasta de desenvolvimento conta como impedida: nada se aplica sem conferir.
  let ultimo: ModoDaPasta = deGit ? { tipo: "git", impedimento: "instalacao_de_desenvolvimento" } : { tipo: "pacote" };
  let leituras = 0;

  const git = (args: readonly string[], prazoMs = PRAZO_DA_LEITURA_MS) =>
    deps.supervisor.executar({ argv: ["git", "-C", deps.dirRepo, ...args], env: AMBIENTE_DO_GIT }, prazoMs);

  /** A saída de um comando que deu certo, sem a quebra de linha; `null` quando ele falhou ou não começou. */
  async function ler(args: readonly string[]): Promise<string | null> {
    const feito = await git(args);
    return feito.iniciou && feito.codigo === 0 ? feito.stdout.trim() : null;
  }

  async function impedimento(): Promise<ImpedimentoDoGit | null> {
    const mudancas = await ler(["status", "--porcelain"]);
    if (mudancas === null) return "instalacao_de_desenvolvimento";
    const branch = await ler(["symbolic-ref", "--short", "-q", "HEAD"]);
    // Sem branch (HEAD solto) é o mesmo que estar fora da branch padrão.
    if (branch === null || branch === "") return "desenvolvimento_fora_da_branch_padrao";
    const upstream = await ler(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    const remoto = await ler(["config", "--get", `branch.${branch}.remote`]);
    if (upstream === null || upstream === "" || remoto === null || remoto === "") return "desenvolvimento_sem_upstream";
    // A branch padrão é a que o `origin/HEAD` do clone aponta; sem ele, `main`.
    const cabeca = await ler(["symbolic-ref", "--short", "-q", `refs/remotes/${remoto}/HEAD`]);
    const padrao = cabeca !== null && cabeca.startsWith(`${remoto}/`) ? cabeca.slice(remoto.length + 1) : "main";
    if (branch !== padrao || upstream !== `${remoto}/${padrao}`) return "desenvolvimento_fora_da_branch_padrao";
    if (mudancas !== "") return "desenvolvimento_com_mudancas";
    return null;
  }

  return {
    modo: () => ultimo,
    async conferir() {
      if (!deGit) return ultimo;
      // Cada pedido lê de novo: uma leitura que começou antes dele pode não ter visto a mudança que ele quer ver.
      const esta = ++leituras;
      const lido: ModoDaPasta = { tipo: "git", impedimento: await impedimento() };
      if (esta === leituras) ultimo = lido;
      return lido;
    },
    async puxar() {
      // O stderr do Git pode trazer o endereço do remoto, às vezes com credencial: ao registro vai só o código.
      const busca = await git(["fetch", "--quiet"], PRAZO_DO_FETCH_MS);
      if (!busca.iniciou || busca.codigo !== 0) return { ok: false, motivo: "sem_internet", detalhe: `o git fetch saiu com ${busca.codigo ?? "limite de tempo"}` };
      const juntou = await git(["merge", "--ff-only", "--quiet", "@{u}"], PRAZO_DO_MERGE_MS);
      if (!juntou.iniciou || juntou.codigo !== 0) return { ok: false, motivo: "desenvolvimento_divergiu", detalhe: `o git merge --ff-only saiu com ${juntou.codigo ?? "limite de tempo"}` };
      return { ok: true };
    },
  };
}
