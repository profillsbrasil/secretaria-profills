import { somar } from "./maquina";
import type { ConfigEmail, Instante } from "./tipos";

declare const marcaDoServidor: unique symbol;

/**
 * Um servidor de e-mail, `host:porta` em minúsculas. Contas no mesmo servidor dividem a espera e a
 * fila de conexões: o provedor vê o endereço de internet do escritório, não a conta.
 */
export type ChaveDoServidor = string & { readonly [marcaDoServidor]: "ChaveDoServidor" };

/** Única entrada de `ChaveDoServidor`. */
export function chaveDoServidor(config: Pick<ConfigEmail, "servidor" | "porta">): ChaveDoServidor {
  return `${config.servidor.toLowerCase()}:${config.porta}` as ChaveDoServidor;
}

/** Quantas vezes seguidas o servidor não respondeu, e até quando a Secretária não abre conexão com ele. */
export interface EsperaDoServidor {
  readonly falhas: number;
  readonly ate: Instante;
}

/**
 * A espera depois de cada falha seguida: a primeira espera 2 minutos, a segunda 15, a terceira 30,
 * e da quarta em diante 60. Tentativas seguidas a um servidor que não responde fazem o provedor
 * bloquear o endereço de internet de quem tenta, e no escritório esse endereço é de todos.
 */
export const ESPERAS_APOS_FALHA_MS = [2 * 60_000, 15 * 60_000, 30 * 60_000, 60 * 60_000] as const;

/** A espera nova depois de o servidor não responder em `agora`. `anterior` é a espera gravada, vencida ou não. */
export function esperaAposFalha(anterior: EsperaDoServidor | null, agora: Instante): EsperaDoServidor {
  const falhas = (anterior?.falhas ?? 0) + 1;
  const ms = ESPERAS_APOS_FALHA_MS[falhas - 1] ?? ESPERAS_APOS_FALHA_MS[3];
  return { falhas, ate: somar(agora, ms) };
}

/** O fim da espera, se ela ainda vale em `agora`. `null` sem espera ou com a espera vencida. */
export function emEsperaAte(espera: EsperaDoServidor | null, agora: Instante): Instante | null {
  return espera !== null && Date.parse(agora) < Date.parse(espera.ate) ? espera.ate : null;
}

/** O portão não abriu a conexão: o servidor está em espera até `ate`. */
export interface FalhaEmEspera {
  readonly ok: false;
  readonly motivo: "em_espera";
  readonly ate: Instante;
}
