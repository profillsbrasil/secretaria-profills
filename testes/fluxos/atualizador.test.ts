/**
 * O atualizador em processos de verdade, numa instalação mínima em pasta temporária com a própria
 * pasta de dados: o `main.ts` da versão nova troca a pasta, roda o `instalar` e sobe o servidor.
 * Na queda, quem volta é o `bun secretaria abrir` da própria instalação, como o vendedor o roda.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { atualizar, caminhosDoAtualizador, efeitosReais, lerAndamento, recuperar, type Andamento } from "../../nucleo/atualizador";
import { bancoEmUso } from "../../nucleo/banco/abrir";
import { type Resultado } from "../../nucleo/dominio";
import { encerrarPid, vivo } from "../../nucleo/processos";
import { montarInstalacao, type InstalacaoMinima } from "../falsos/instalacao-minima";

const REPO = join(import.meta.dir, "..", "..");
const PRAZO_DO_TESTE_MS = 60_000;
const PRAZO_DA_ESPERA_MS = 20_000;
const INTERVALO_DA_ESPERA_MS = 25;

let instalacao: InstalacaoMinima;
let soltos: number[] = [];
afterEach(async () => {
  for (const pid of soltos.splice(0)) await encerrarPid(pid, { educado: false });
  await instalacao.limpar();
});

const ambienteDaInstalacao = () => ({ ...process.env, SECRETARIA_DADOS: instalacao.dirDados });

function rodarProcesso(argv: string[]): { readonly codigo: number | null; readonly stdout: string; readonly stderr: string } {
  const feito = Bun.spawnSync(argv, { cwd: instalacao.raiz, env: ambienteDaInstalacao(), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  return { codigo: feito.exitCode, stdout: feito.stdout.toString(), stderr: feito.stderr.toString() };
}

async function esperar(condicao: () => boolean, oQue: string): Promise<void> {
  const fim = Date.now() + PRAZO_DA_ESPERA_MS;
  while (!condicao()) {
    if (Date.now() >= fim) throw new Error(`${oQue} não aconteceu em ${PRAZO_DA_ESPERA_MS} ms`);
    await Bun.sleep(INTERVALO_DA_ESPERA_MS);
  }
}

/** O pid que um processo da instalação mínima anunciou na pasta de dados. O teste o encerra no fim, se sobrar. */
async function pidAnunciado(nome: string): Promise<number> {
  const arquivo = join(instalacao.dirDados, nome);
  await esperar(() => existsSync(arquivo), `o anúncio ${nome}`);
  const pid = Number(readFileSync(arquivo, "utf8"));
  soltos.push(pid);
  return pid;
}

/** Processo que não é filho do teste some depois de quem o adotou recolher: só resta conferir. */
async function morreu(pid: number): Promise<boolean> {
  try {
    await esperar(() => !vivo(pid), `a morte do pid ${pid}`);
    return true;
  } catch {
    return false;
  }
}

/** O Windows solta o lock da trava depois que o processo morto some. */
const travaLivre = () => esperar(() => !bancoEmUso(caminhosDoAtualizador(instalacao.raiz, instalacao.dirDados).trava), "a trava livre");

function andamentoNoDisco(): Andamento {
  const lido = lerAndamento(caminhosDoAtualizador(instalacao.raiz, instalacao.dirDados).andamento);
  if (lido.tipo !== "lido") throw new Error(`o andamento está ${lido.tipo}`);
  return lido.andamento;
}

/** `bun secretaria abrir` num processo, na pasta da instalação: o `package.json` e o CLI são os que estiverem nela. */
function rodarAbrir(): Resultado<unknown> {
  const saida = rodarProcesso([process.execPath, "run", "secretaria", "abrir", "--sem-navegador", "--json"]);
  const ultima = saida.stdout.trimEnd().split("\n").at(-1) ?? "";
  try {
    return JSON.parse(ultima) as Resultado<unknown>;
  } catch {
    throw new Error(`o abrir saiu com ${saida.codigo} sem resposta: ${saida.stderr}${saida.stdout}`);
  }
}

describe("matar o atualizador e rodar abrir volta à 0.1.0", () => {

  test(
    "abrir com o atualizador vivo responde atualizacao_em_andamento e não mexe em nada",
    async () => {
      instalacao = montarInstalacao();
      let chegou = () => {};
      let soltar = () => {};
      const noInstalar = new Promise<void>((resolver) => (chegou = resolver));
      const segurando = new Promise<void>((resolver) => (soltar = resolver));
      const reais = efeitosReais();
      const atualizando = atualizar(
        { raizDoRepo: instalacao.raiz, dirDados: instalacao.dirDados },
        {
          ...reais,
          iniciarInstalar(raizDoRepo, dirDados) {
            chegou();
            return { pid: undefined, fim: segurando.then(() => reais.iniciarInstalar(raizDoRepo, dirDados).fim) };
          },
        },
      );
      await noInstalar;

      const aberto = rodarAbrir();
      expect(aberto).toMatchObject({ ok: false, erro: { codigo: "atualizacao_em_andamento" } });
      expect(instalacao.pidDoServidor()).toBeNull();

      soltar();
      expect((await atualizando).tipo).toBe("concluida");
      expect(await instalacao.versaoNoAr()).toBe("0.2.0");
    },
    PRAZO_DO_TESTE_MS,
  );
});

describe("matar o atualizador com o instalar da versão nova ainda vivo", () => {

  test(
    "encerrar o instalar encerra também os processos que ele subiu",
    async () => {
      instalacao = montarInstalacao();
      writeFileSync(join(instalacao.raiz, "instalar-com-neto"), "");
      const efeitos = efeitosReais();

      const instalando = efeitos.iniciarInstalar(instalacao.raiz, instalacao.dirDados);
      if (instalando.pid === undefined) throw new Error("o instalar não nasceu");
      soltos.push(instalando.pid);
      const neto = await pidAnunciado("neto");
      expect(efeitos.existe(instalando.pid)).toBe(true);

      expect(await efeitos.encerrarArvore(instalando.pid)).toBe(true);

      expect(await instalando.fim).toMatchObject({ ok: false });
      expect(efeitos.existe(instalando.pid)).toBe(false);
      expect(await morreu(neto)).toBe(true);
    },
    PRAZO_DO_TESTE_MS,
  );
});

describe("queda com o servidor da versão nova ainda nascendo", () => {
  /** O atualizador morre logo depois de subir o servidor da 0.2.0, que para antes de abrir o banco. */
  async function cairComOServidorNascendo(): Promise<number> {
    instalacao = montarInstalacao({ naNova: { "servidor-espera": "" } });
    rodarProcesso([process.execPath, join(REPO, "testes", "falsos", "atualizador-que-cai.ts"), instalacao.raiz, instalacao.dirDados, "servidor-nascendo"]);
    expect(andamentoNoDisco().fase).toBe("subir");
    const servidor = await pidAnunciado("servidor-comecou");
    await travaLivre();
    return servidor;
  }

  test(
    "a volta espera o servidor responder e só grava o fim",
    async () => {
      await cairComOServidorNascendo();
      const reais = efeitosReais();

      const volta = await recuperar(
        { raizDoRepo: instalacao.raiz, dirDados: instalacao.dirDados, versaoNoAr: null },
        {
          ...reais,
          // A sonda só roda com a volta já esperando o servidor: é aí que ele segue.
          async versaoNoAr(dirDados, pid) {
            writeFileSync(join(instalacao.dirDados, "servidor-siga"), "");
            return reais.versaoNoAr(dirDados, pid);
          },
        },
      );

      expect(volta).toEqual({ tipo: "concluida", de: "0.1.0", para: "0.2.0" });
      expect(andamentoNoDisco()).toMatchObject({ fase: "concluido", falha: null });
      expect(await instalacao.versaoNoAr()).toBe("0.2.0");
    },
    PRAZO_DO_TESTE_MS,
  );
});
