/**
 * Quando o painel avisa o servidor de que o vendedor está com ele na frente (`POST /api/painel/aberto`).
 * O servidor decide se lê de novo: só com a leitura de mais de 30 minutos, e uma rodada por vez. O painel
 * avisa ao carregar, ao voltar para a aba e uma vez por minuto com ela na frente. Aba de fundo não avisa:
 * ninguém está olhando.
 */

export const AVISO_A_CADA_MS = 60_000;

/** Voltar e sair da aba várias vezes seguidas não vira um aviso por volta. */
export const ESPACO_MINIMO_MS = 30_000;

/** Vale igual ao carregar, ao voltar para a aba e a cada minuto: o que decide é a aba na frente e o último aviso. */
export function deveAvisarPainelAberto(entrada: { readonly visivel: boolean; readonly ultimoAvisoMs: number | null; readonly agoraMs: number }): boolean {
  if (!entrada.visivel) return false;
  return entrada.ultimoAvisoMs === null || entrada.agoraMs - entrada.ultimoAvisoMs >= ESPACO_MINIMO_MS;
}
