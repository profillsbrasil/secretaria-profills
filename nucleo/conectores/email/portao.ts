import { apagarEsperaDoServidor, gravarEsperaDoServidor, lerEsperasDosServidores, type BancoAberto } from "../../banco";
import {
  chaveDoServidor,
  emEsperaAte,
  esperaAposFalha,
  type ChaveDoServidor,
  type ConfigEmail,
  type EsperaDoServidor,
  type FalhaEmEspera,
  type Instante,
} from "../../dominio";

/**
 * Entre o começo de uma conexão e o da seguinte ao mesmo servidor. As contas do escritório saem
 * do mesmo endereço de internet, e o provedor conta as conexões por ele.
 */
export const INTERVALO_ENTRE_CONEXOES_MS = 2_000;

/** Como a conexão terminou, do lado do servidor. Só `nao_respondeu` conta para a espera. */
export type DesfechoDaConexao =
  /** O login passou, ou o servidor recusou a senha, ou mostrou um certificado: ele está de pé. */
  | "respondeu"
  | "nao_respondeu"
  /** DNS ou rede desta máquina fora do ar: o pedido nunca chegou ao servidor. */
  | "sem_rede"
  /** O sinal de aborto cortou a conexão. */
  | "cortada";

export interface PortaoDoEmail {
  /** Até quando o servidor desta configuração está em espera. `null` fora da espera. */
  esperaAte(config: ConfigEmail): Instante | null;
  /**
   * A única passagem para uma conexão IMAP. Espera a vez do servidor (uma conexão por vez, com
   * `INTERVALO_ENTRE_CONEXOES_MS` entre os começos) e, com o servidor em espera, devolve
   * `em_espera` sem chamar `conectar`. O sinal de aborto corta a fila; `conectar` é chamado mesmo
   * assim e confere o sinal antes de abrir a conexão. O desfecho grava, aumenta ou apaga a espera.
   */
  passar<T>(
    config: ConfigEmail,
    sinal: AbortSignal | undefined,
    conectar: () => Promise<{ readonly resultado: T; readonly desfecho: DesfechoDaConexao }>,
  ): Promise<T | FalhaEmEspera>;
}

export interface OpcoesDoPortao {
  readonly banco: BancoAberto;
  readonly agora: () => Instante;
  /** Só o teste troca. Sem ele, `INTERVALO_ENTRE_CONEXOES_MS`. */
  readonly intervaloMs?: number;
  /** Uma espera começou ou acabou: a próxima tentativa das contas desse servidor mudou. */
  readonly aoMudar: () => void;
}

/** Resolve quando `promessa` resolve ou o sinal corta, o que vier primeiro. */
function ateOuCorte(promessa: Promise<unknown>, sinal: AbortSignal | undefined): Promise<void> {
  if (sinal === undefined) return promessa.then(() => {});
  if (sinal.aborted) return Promise.resolve();
  return new Promise((resolver) => {
    const cortar = () => resolver();
    sinal.addEventListener("abort", cortar, { once: true });
    void promessa.then(() => {
      sinal.removeEventListener("abort", cortar);
      resolver();
    });
  });
}

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

/** Um portão por processo: as esperas vêm do banco e ficam em memória, gravadas a cada mudança. */
export function criarPortao(opcoes: OpcoesDoPortao): PortaoDoEmail {
  const { banco, agora, aoMudar } = opcoes;
  const intervaloMs = opcoes.intervaloMs ?? INTERVALO_ENTRE_CONEXOES_MS;
  const esperas = new Map<ChaveDoServidor, EsperaDoServidor>(lerEsperasDosServidores(banco));
  /** A cauda da fila de cada servidor: resolve quando a última conexão pedida terminou. */
  const filas = new Map<ChaveDoServidor, Promise<void>>();
  /** O começo da última conexão a cada servidor, no relógio monotônico. */
  const inicios = new Map<ChaveDoServidor, number>();

  function registrar(chave: ChaveDoServidor, desfecho: DesfechoDaConexao): void {
    if (desfecho === "nao_respondeu") {
      const espera = esperaAposFalha(esperas.get(chave) ?? null, agora());
      esperas.set(chave, espera);
      gravarEsperaDoServidor(banco, chave, espera);
      aoMudar();
    } else if (desfecho === "respondeu" && esperas.has(chave)) {
      esperas.delete(chave);
      apagarEsperaDoServidor(banco, chave);
      aoMudar();
    }
  }

  return {
    esperaAte: (config) => emEsperaAte(esperas.get(chaveDoServidor(config)) ?? null, agora()),

    async passar(config, sinal, conectar) {
      const chave = chaveDoServidor(config);
      const anterior = filas.get(chave) ?? Promise.resolve();
      let soltar = () => {};
      const minha = new Promise<void>((resolver) => (soltar = resolver));
      const cauda = anterior.then(() => minha);
      filas.set(chave, cauda);
      try {
        await ateOuCorte(anterior, sinal);
        const ultimo = inicios.get(chave);
        if (ultimo !== undefined && intervaloMs > 0) await ateOuCorte(dormir(ultimo + intervaloMs - performance.now()), sinal);
        if (sinal?.aborted !== true) {
          const ate = emEsperaAte(esperas.get(chave) ?? null, agora());
          if (ate !== null) return { ok: false, motivo: "em_espera", ate };
          inicios.set(chave, performance.now());
        }
        const { resultado, desfecho } = await conectar();
        registrar(chave, desfecho);
        return resultado;
      } finally {
        soltar();
        if (filas.get(chave) === cauda) filas.delete(chave);
      }
    },
  };
}
