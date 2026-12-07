import type { EstadoDaTranscricao } from "../dominio";
import type { TextoDoSelo } from "./email";

/**
 * A linha da transcrição de áudio em Recursos, em Conexões, e a gaveta da chave. "Conferindo" é só da tela:
 * vale enquanto o pedido de salvar a chave anda, e o servidor não o conhece.
 */

export const NOME_DA_TRANSCRICAO = "Transcrição de áudio";

export function seloDaTranscricao(estado: EstadoDaTranscricao, conferindo: boolean): TextoDoSelo {
  if (conferindo) return { tom: "andamento", texto: "Conferindo" };
  return estado.fase === "com_chave" ? { tom: "ok", texto: "Chave adicionada" } : { tom: "neutro", texto: "Sem chave" };
}

/** O que muda na gaveta entre adicionar a primeira chave e trocar a que já está salva. */
export interface TextosDaGaveta {
  /** Com chave salva: a gaveta avisa que a atual vale até a nova ser salva. */
  readonly trocando: boolean;
  readonly salvar: string;
  readonly abrir: string;
}

export function textosDaGaveta(estado: EstadoDaTranscricao): TextosDaGaveta {
  return estado.fase === "com_chave"
    ? { trocando: true, salvar: "Salvar a chave nova", abrir: "Trocar chave" }
    : { trocando: false, salvar: "Salvar chave", abrir: "Adicionar chave" };
}
