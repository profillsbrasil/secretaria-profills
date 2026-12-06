/**
 * A chamada da aba: o `abrir` achou esta aba viva e, em vez de abrir outra, o servidor mandou `event: chamar`.
 * O título da aba pisca para o vendedor achá-la entre as outras. Sem notificação do sistema e sem permissão.
 * Acaba quando a janela ganha o foco ou quando passa `CHAMADA_DURA_MS`, e o título volta ao da tela.
 */

export const CHAMADA_DURA_MS = 15_000;

/** Devagar de propósito: um piscar por segundo. O Chrome também não roda timer de aba escondida mais rápido que isso. */
export const PISCA_A_CADA_MS = 1_000;

export const TITULO_DA_CHAMADA = "Secretária está aqui";

/**
 * O título da aba `decorridoMs` depois da chamada. Começa no de chamada, para a aba escondida mostrar algo já no
 * primeiro quadro. Com `prefers-reduced-motion`, o título de chamada fica parado até a chamada acabar.
 */
export function tituloNaChamada(entrada: { readonly base: string; readonly decorridoMs: number; readonly reduzirMovimento: boolean }): string {
  if (entrada.decorridoMs >= CHAMADA_DURA_MS) return entrada.base;
  if (entrada.reduzirMovimento) return TITULO_DA_CHAMADA;
  return Math.floor(entrada.decorridoMs / PISCA_A_CADA_MS) % 2 === 0 ? TITULO_DA_CHAMADA : entrada.base;
}
