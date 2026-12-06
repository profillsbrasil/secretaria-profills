/**
 * A pasta de desenvolvimento se atualiza de ponta a ponta, contra a release falsa e um remoto Git local: o
 * servidor do palco, que diz uma versão antiga, puxa a `main` (que não traz nada: a pasta já tinha a versão,
 * só o processo era antigo), roda o `bun install` e sobe o atualizador da pasta com `--reiniciar`, que espera o
 * banco, sobe o servidor do código da pasta e grava `concluido`. A aba que pediu continua entrando.
 */
import { afterEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EstadoDaAtualizacao } from "../../nucleo/atualizacao";
import { caminhosDoAtualizador, lerAndamento } from "../../nucleo/atualizador";
import { encerrarPid, vivo } from "../../nucleo/processos";
import { VERSAO_DO_NUCLEO, lerArquivoDoServidor, type ArquivoDoServidor } from "../../nucleo/servidor";
import { criarRepositorio, git, type RepositorioDeTeste } from "../falsos/git";
import { subirReleaseFalsa, type ReleaseFalsa } from "../falsos/release";
import { cliDaInstalacao } from "../falsos/secretaria-de-verdade";
import { subirPalco, type Palco } from "../servidor/palco";

const REPO = join(import.meta.dir, "..", "..");
/** O servidor do palco diz a versão deste repo; a pasta e a release já estão na seguinte. */
const DE = VERSAO_DO_NUCLEO;
const PARA = `${Number(DE.split(".")[0]) + 1}.0.0`;
const PRAZO_DO_TESTE_MS = 120_000;
const PRAZO_DO_RESTART_MS = 90_000;

let palco: Palco | null = null;
let release: ReleaseFalsa | null = null;
let repo: RepositorioDeTeste | null = null;
let pidDoNovo: number | null = null;

afterEach(async () => {
  if (pidDoNovo !== null && vivo(pidDoNovo)) await encerrarPid(pidDoNovo, { educado: false });
  await palco?.limpar();
  await release?.parar();
  repo?.limpar();
  palco = release = repo = pidDoNovo = null;
});

async function esperarOServidorNovo(dirRepo: string, dirDados: string): Promise<ArquivoDoServidor> {
  const fim = Date.now() + PRAZO_DO_RESTART_MS;
  for (;;) {
    const andamento = lerAndamento(caminhosDoAtualizador(dirRepo, dirDados).andamento);
    const fase = andamento.tipo === "lido" ? andamento.andamento.fase : null;
    if (fase === "desfeito") throw new Error(`o restart não terminou: ${JSON.stringify(andamento)}`);
    const arquivo = lerArquivoDoServidor(join(dirDados, "servidor.json"));
    if (fase === "concluido" && arquivo !== null) return arquivo;
    if (Date.now() >= fim) {
      const log = (nome: string) => {
        try {
          return readFileSync(join(dirDados, "logs", nome), "utf8").slice(-2_000);
        } catch {
          return "";
        }
      };
      throw new Error(`o servidor da pasta não voltou.\natualizador: ${log("atualizador.log")}\nservidor: ${log("servidor-saida.log")}`);
    }
    await Bun.sleep(200);
  }
}

test(
  "a pasta de desenvolvimento já com a versão: o pull não traz nada, o restart sobe o código da pasta, e a aba que pediu vê atualizado",
  async () => {
    const r = (release = await subirReleaseFalsa());
    const cli = cliDaInstalacao({ origem: r.endereco.origin, chaves: r.chaves });
    const pasta = (repo = criarRepositorio({
      "package.json": JSON.stringify({ name: "secretaria-profills", version: PARA }),
      "bunfig.toml": '[install]\nauto = "disable"\n',
      "nucleo/cli/main.ts": cli,
      "nucleo/atualizador/main.ts": readFileSync(join(REPO, "nucleo", "atualizador", "main.ts"), "utf8"),
    }));
    const dirRepo = pasta.pasta;
    const antes = git(dirRepo, "rev-parse", "HEAD");
    await r.publicar(PARA);

    const p = (palco = await subirPalco({ dirRepo }, { versoes: r.fonte(2_000) }));
    const { dirDados } = p.bancada;
    writeFileSync(join(dirDados, "ambiente.json"), JSON.stringify({ porta: 0, crmRecurso: "http://127.0.0.1:9/mcp" }));
    expect(((await (await p.painel("/api/atualizacao")).json()) as { dados: EstadoDaAtualizacao }).dados).toMatchObject({ fase: "versao_nova", impedimento: null, bloqueio: null });

    const eventos = await p.eventosDoPainel();
    const pedido = (await (await p.painel("/api/atualizacao/aplicar", { method: "POST" })).json()) as { dados: EstadoDaAtualizacao };
    expect(pedido.dados).toMatchObject({ fase: "atualizando", instalada: DE, para: PARA, passo: "baixando" });
    await p.servidor.parado;
    await eventos.fim;
    expect(['"passo":"instalando"', '"passo":"reiniciando"'].every((passo) => eventos.textos.join("").includes(passo))).toBe(true);

    const novo = await esperarOServidorNovo(dirRepo, dirDados);
    pidDoNovo = novo.pid;
    const info = (await (await fetch(`${novo.origem}/api/info`)).json()) as { dados: { versaoNucleo: string } };
    expect(info.dados.versaoNucleo).toBe(PARA);
    const daAba = await fetch(`${novo.origem}/api/atualizacao`, { headers: { Cookie: p.cookie, "Sec-Fetch-Site": "same-origin" } });
    expect(daAba.status).toBe(200);
    expect(((await daAba.json()) as { dados: EstadoDaAtualizacao }).dados).toMatchObject({ fase: "atualizado", instalada: PARA, de: DE, nucleoMudado: null });

    const lido = lerAndamento(caminhosDoAtualizador(dirRepo, dirDados).andamento);
    expect(lido.tipo === "lido" ? lido.andamento : null).toMatchObject({ de: DE, para: PARA, fase: "concluido", trocas: [], restaurarDados: false, falha: null });
    expect(git(dirRepo, "rev-parse", "HEAD")).toBe(antes);
    expect(git(dirRepo, "status", "--porcelain")).toBe("");

    const parada = await fetch(`${novo.origem}/api/servidor/parar`, { method: "POST", headers: { Authorization: `Bearer ${novo.token}` } });
    expect(parada.status).toBe(200);
  },
  PRAZO_DO_TESTE_MS,
);
