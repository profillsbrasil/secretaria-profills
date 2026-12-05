import type { Instante } from "./tipos";
import type { CanalDeVinculo } from "./vinculo";

/**
 * Um trecho de uma conversa: da primeira à última mensagem que o agente revisou de uma vez. É a origem
 * de um cartão da fila e a unidade da revisão de conversas. Só ids e instantes, nunca texto.
 */
export interface MensagemDoTrecho {
  readonly id: string;
  /** O instante da mensagem no canal. No WhatsApp, em segundos. */
  readonly em: Instante;
}

export interface Trecho {
  readonly canal: CanalDeVinculo;
  /** A conversa no canal: no WhatsApp, o JID do wacli. */
  readonly conversa: string;
  readonly primeira: MensagemDoTrecho;
  readonly ultima: MensagemDoTrecho;
}

/** Quantas mensagens o servidor lê de uma conversa por pedido: o trecho pendente tem no máximo isto, e a gaveta do trecho de um cartão mostra no máximo isto. */
export const MENSAGENS_DO_TRECHO_NO_MAXIMO = 200;

/**
 * Dois trechos da mesma conversa que dividem algum instante, os extremos inclusive. O instante do WhatsApp é
 * em segundos: duas mensagens no mesmo segundo caem no mesmo ponto, e a que vem depois da última de um trecho,
 * nesse segundo, conta como dentro dele.
 */
export function trechosSeSobrepoem(a: Trecho, b: Trecho): boolean {
  if (a.canal !== b.canal || a.conversa !== b.conversa) return false;
  return Date.parse(a.primeira.em) <= Date.parse(b.ultima.em) && Date.parse(b.primeira.em) <= Date.parse(a.ultima.em);
}

/** O que a revisão de um trecho deu: um cartão proposto, já estava no CRM, ou nada a registrar. */
export const DESFECHOS_DA_REVISAO = ["cartao", "ja_no_crm", "nada_a_registrar"] as const;
export type DesfechoDaRevisao = (typeof DESFECHOS_DA_REVISAO)[number];

/** Os desfechos que o agente marca sem cartão. O `cartao` só nasce junto do cartão, ao propor. */
export const DESFECHOS_SEM_CARTAO = ["ja_no_crm", "nada_a_registrar"] as const satisfies readonly DesfechoDaRevisao[];
export type DesfechoSemCartao = (typeof DESFECHOS_SEM_CARTAO)[number];

/** A última revisão de uma conversa, como o Meu dia e a lista de pendentes a mostram. Sem texto. */
export interface RevisaoDaConversa {
  readonly revisada_em: Instante;
  readonly desfecho: DesfechoDaRevisao;
  /** O cartão que saiu da revisão. `null` sem cartão. */
  readonly escrita_id: string | null;
  /** A primeira e a última mensagem do trecho revisado: mensagem depois da última traz a conversa de volta. */
  readonly de: MensagemDoTrecho;
  readonly ate: MensagemDoTrecho;
}
