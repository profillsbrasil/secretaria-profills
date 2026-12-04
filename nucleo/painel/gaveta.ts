import type { CanalDeVinculo } from "../dominio";
import type { ItemDoDia } from "./meu-dia";

/**
 * A gaveta aberta no Meu dia: uma por vez. `chave` é a do item no canal: o telefone, ou o id `e-...`
 * do item de e-mail. Escolher o cliente abre por Escolher cliente; as outras, pelo Ver da linha.
 */
export type GavetaDoDia =
  | { readonly tipo: "tarefa"; readonly id: string }
  | { readonly tipo: "compromisso"; readonly id: number }
  | { readonly tipo: "cartao"; readonly id: string }
  | { readonly tipo: "escolher"; readonly canal: CanalDeVinculo; readonly chave: string }
  | { readonly tipo: "quarentena"; readonly canal: "whatsapp"; readonly chave: string }
  | { readonly tipo: "email"; readonly canal: "email"; readonly chave: string };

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
      if (conversa.canal === "email") return { tipo: "email", canal: "email", chave: conversa.id };
      return item.tipo === "responder" && item.conversa.canal === "whatsapp" && item.conversa.em_quarentena ? { tipo: "quarentena", canal: "whatsapp", chave: item.conversa.telefone } : null;
    }
    default:
      return null;
  }
}

export function mesmaGaveta(a: GavetaDoDia, b: GavetaDoDia): boolean {
  if (a.tipo !== b.tipo) return false;
  return "id" in a && "id" in b ? a.id === b.id : "chave" in a && "chave" in b && a.canal === b.canal && a.chave === b.chave;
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
