import { MENSAGENS_DA_CONVERSA_PARA_LER, type CanalDeVinculo, type MensagemParaLer, type RevisaoDaConversa, type Trecho } from "../dominio";
import { momento, periodo } from "./tempo";

/**
 * A revisão de conversas no painel: de onde saiu o texto de um cartão, as mensagens desse trecho entre as
 * últimas que a Secretária lê, e até onde o agente revisou uma conversa. Só texto fixo, ids e instantes.
 */

const NOMES_DO_CANAL: Record<CanalDeVinculo, string> = { whatsapp: "Conversa do WhatsApp", email: "Conversa de e-mail" };

/** "Conversa do WhatsApp, de 3 a 4 de dezembro": de onde saiu o texto do cartão, no fuso de Brasília. */
export function fraseDaOrigem(origem: Trecho): string {
  return `${NOMES_DO_CANAL[origem.canal]}, ${periodo(origem.primeira.em, origem.ultima.em)}`;
}

/**
 * As mensagens do trecho entre as últimas lidas da conversa. `sem_o_comeco`: as primeiras ficaram antes das
 * lidas. `antigo`: o trecho inteiro ficou antes delas. `sumiu`: as lidas cobrem o trecho e nenhuma cai nele.
 */
export type TrechoNaLeitura =
  | { readonly tipo: "inteiro" | "sem_o_comeco"; readonly mensagens: readonly MensagemParaLer[] }
  | { readonly tipo: "vazia" | "antigo" | "sumiu" };

export function trechoNaLeitura(mensagens: readonly MensagemParaLer[], origem: Trecho): TrechoNaLeitura {
  if (mensagens.length === 0) return { tipo: "vazia" };
  const [de, ate] = [Date.parse(origem.primeira.em), Date.parse(origem.ultima.em)];
  const comeco = Math.min(...mensagens.map((mensagem) => Date.parse(mensagem.em)));
  const dentro = mensagens.filter((mensagem) => Date.parse(mensagem.em) >= de && Date.parse(mensagem.em) <= ate);
  if (dentro.length === 0) return { tipo: comeco > ate ? "antigo" : "sumiu" };
  return { tipo: comeco > de ? "sem_o_comeco" : "inteiro", mensagens: dentro };
}

/** A frase de cada caso do trecho. `null` quando as mensagens aparecem inteiras e falam por si. */
export const FRASES_DO_TRECHO: Record<TrechoNaLeitura["tipo"], string | null> = {
  inteiro: null,
  sem_o_comeco: `As primeiras mensagens deste trecho são mais antigas que as ${MENSAGENS_DA_CONVERSA_PARA_LER} últimas da conversa e não aparecem aqui. Confira no WhatsApp.`,
  antigo: `As mensagens deste trecho são mais antigas que as ${MENSAGENS_DA_CONVERSA_PARA_LER} últimas da conversa, e a Secretária mostra só as ${MENSAGENS_DA_CONVERSA_PARA_LER} últimas. Confira no WhatsApp.`,
  sumiu: "O WhatsApp desta máquina não tem mais as mensagens deste trecho. Confira no WhatsApp do celular.",
  vazia: "O WhatsApp não tem mensagens desta conversa nesta máquina.",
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
