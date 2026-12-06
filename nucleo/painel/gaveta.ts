import type { CanalDeVinculo, DuvidaDeCliente } from "../dominio";
import { chaveDaDuvida } from "./conversas";
import type { ItemDoDia } from "./meu-dia";

/**
 * A gaveta aberta no Meu dia: uma por vez. `chave` é a do item no canal: o telefone, ou o id `e-...`
 * do item de e-mail. Abre pelo Ver da linha; Escolher cliente abre a mesma gaveta da conversa, com a
 * escolha embaixo das mensagens. A conversa do WhatsApp mostra as últimas mensagens, as em quarentena junto.
 */
export type GavetaDoDia =
  | { readonly tipo: "tarefa"; readonly id: string }
  | { readonly tipo: "compromisso"; readonly id: number }
  | { readonly tipo: "cartao"; readonly id: string }
  | { readonly tipo: "conversa"; readonly canal: "whatsapp"; readonly chave: string }
  | { readonly tipo: "email"; readonly canal: "email"; readonly chave: string }
  /** A lista de tudo o que saiu do Meu dia, aberta pelo botão embaixo do bloco. */
  | { readonly tipo: "ignorados" };

export type GavetaDaConversa = Extract<GavetaDoDia, { readonly canal: CanalDeVinculo }>;

/** O que o Ver da linha abre, ou `null` quando a linha não tem Ver. */
export function gavetaDoItem(item: ItemDoDia): GavetaDoDia | null {
  switch (item.tipo) {
    case "tarefa":
      return { tipo: "tarefa", id: item.tarefa.id };
    case "compromisso":
      return { tipo: "compromisso", id: item.compromisso.id };
    case "aprovar":
      return { tipo: "cartao", id: item.escrita.id };
    case "responder":
    case "esperando": {
      const { conversa } = item;
      return conversa.canal === "email" ? { tipo: "email", canal: "email", chave: conversa.id } : { tipo: "conversa", canal: "whatsapp", chave: conversa.telefone };
    }
    case "duvida":
      return gavetaDaDuvida(item.duvida);
    default:
      return null;
  }
}

/**
 * A gaveta de um contato de Qual cliente?: a mesma de Ver conversa e de Ver e-mail, pela chave da conversa. A de
 * Responder e a de Esperando cliente abrem a gaveta do bloco; a de fora, a da própria linha. Sem conversa
 * guardada, a do e-mail vai pelo endereço.
 */
export function gavetaDaDuvida(duvida: DuvidaDeCliente): GavetaDaConversa {
  return duvida.canal === "whatsapp" ? { tipo: "conversa", canal: "whatsapp", chave: duvida.telefone } : { tipo: "email", canal: "email", chave: chaveDaDuvida(duvida) };
}

export function mesmaGaveta(a: GavetaDoDia, b: GavetaDoDia): boolean {
  if (a.tipo !== b.tipo) return false;
  if ("id" in a && "id" in b) return a.id === b.id;
  if ("chave" in a && "chave" in b) return a.canal === b.canal && a.chave === b.chave;
  return true;
}

/** Onde o aberto está na lista: a posição contada de 1, o total e os vizinhos. */
export interface PassoNaLista<A> {
  readonly posicao: number;
  readonly total: number;
  readonly anterior: A | null;
  readonly proximo: A | null;
}

/** `null` quando o aberto não está na lista, ou quando ela tem um item só: não há para onde andar. */
export function passoNaLista<A>(lista: readonly A[], ehOAberto: (item: A) => boolean): PassoNaLista<A> | null {
  const indice = lista.findIndex(ehOAberto);
  if (indice < 0 || lista.length < 2) return null;
  return { posicao: indice + 1, total: lista.length, anterior: lista[indice - 1] ?? null, proximo: lista[indice + 1] ?? null };
}

/** As gavetas que o Ver de cada linha abre, na ordem da lista. Linha sem Ver não conta. */
export function gavetasDaLista(itens: readonly ItemDoDia[]): GavetaDoDia[] {
  return itens.flatMap((item) => {
    const gaveta = gavetaDoItem(item);
    return gaveta === null ? [] : [gaveta];
  });
}
