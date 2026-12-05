import { MENSAGENS_DO_TRECHO_NO_MAXIMO, type CanalDeVinculo, type RevisaoDaConversa, type Trecho } from "../dominio";
import { momento, periodo } from "./tempo";

/**
 * A revisão de conversas no painel: de onde saiu o texto de um cartão, o que a leitura desse trecho trouxe,
 * e até onde o agente revisou uma conversa. Só texto fixo, ids e instantes.
 */

const NOMES_DO_CANAL: Record<CanalDeVinculo, string> = { whatsapp: "Conversa do WhatsApp", email: "Conversa de e-mail" };

/** "Conversa do WhatsApp, de 3 a 4 de dezembro": de onde saiu o texto do cartão, no fuso de Brasília. */
export function fraseDaOrigem(origem: Trecho): string {
  return `${NOMES_DO_CANAL[origem.canal]}, ${periodo(origem.primeira.em, origem.ultima.em)}`;
}

/**
 * O que a leitura do trecho trouxe. `cortado`: chegou ao teto, e pode haver mensagens do trecho depois das que
 * vieram. `sumiu`: o WhatsApp desta máquina não tem mais nenhuma delas.
 */
export type TrechoNaLeitura = "inteiro" | "cortado" | "sumiu";

export function trechoNaLeitura({ mensagens, ilegiveis }: { readonly mensagens: readonly unknown[]; readonly ilegiveis: number }): TrechoNaLeitura {
  const lidas = mensagens.length + ilegiveis;
  if (lidas === 0) return "sumiu";
  return lidas >= MENSAGENS_DO_TRECHO_NO_MAXIMO ? "cortado" : "inteiro";
}

/** A frase de cada caso do trecho. `null` quando as mensagens aparecem inteiras e falam por si. */
export const FRASES_DO_TRECHO: Record<TrechoNaLeitura, string | null> = {
  inteiro: null,
  cortado: `A Secretária mostra as ${MENSAGENS_DO_TRECHO_NO_MAXIMO} primeiras mensagens deste trecho. Confira as outras no WhatsApp.`,
  sumiu: "O WhatsApp desta máquina não tem mais as mensagens deste trecho. Confira no WhatsApp do celular.",
};

/** A faixa no alto da conversa: até onde o agente revisou e o que saiu disso. `cartao` é o id do cartão que ainda espera na fila. */
export interface FaixaDaRevisao {
  readonly texto: string;
  readonly cartao: string | null;
}

/**
 * Só `cartao` e `ja_no_crm` têm faixa. O painel sabe do cartão só pela fila do Meu dia: fora dela, ele foi
 * aprovado (e gravado, ou gravando) ou descartado, e a faixa não diz qual dos dois.
 */
export function faixaDaRevisao(revisao: RevisaoDaConversa | null, naFila: ReadonlySet<string>, agora: Date): FaixaDaRevisao | null {
  if (revisao === null) return null;
  const ate = `O agente revisou até ${momento(revisao.ate.em, agora)}.`;
  switch (revisao.desfecho) {
    case "nada_a_registrar":
      return null;
    case "ja_no_crm":
      return { texto: `${ate} O atendimento já estava no CRM.`, cartao: null };
    case "cartao":
      return revisao.escrita_id !== null && naFila.has(revisao.escrita_id)
        ? { texto: `${ate} Ele redigiu um cartão, que espera você na Fila de aprovação.`, cartao: revisao.escrita_id }
        : { texto: `${ate} Você já aprovou ou descartou o cartão que ele redigiu.`, cartao: null };
  }
}
