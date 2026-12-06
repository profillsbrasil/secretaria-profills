/** Como terminou o clique em Copiar mensagem. */
export type ResultadoDaCopia = "copiada" | "selecionada";

/** O que o navegador oferece para copiar. O teste passa um falso. */
export interface AmbienteDaCopia {
  /** `navigator.clipboard.writeText`, ou `null` quando o navegador não oferece (fora de contexto seguro, navegador antigo). */
  readonly escrever: ((texto: string) => Promise<void>) | null;
  /** Seleciona o texto da mensagem na tela. */
  readonly selecionar: () => void;
  /** Copia a seleção pelo caminho antigo do navegador e diz se deu certo. */
  readonly copiarSelecao: () => boolean;
}

/**
 * Copia a mensagem pronta. Sem a área de transferência, a mensagem fica selecionada na tela, e o
 * vendedor copia com o botão direito do mouse: a tela não manda usar atalho de teclado.
 */
export async function copiarMensagem(texto: string, ambiente: AmbienteDaCopia): Promise<ResultadoDaCopia> {
  if (ambiente.escrever !== null) {
    try {
      await ambiente.escrever(texto);
      return "copiada";
    } catch {
      // Permissão negada ou página sem foco: segue para a seleção.
    }
  }
  ambiente.selecionar();
  try {
    return ambiente.copiarSelecao() ? "copiada" : "selecionada";
  } catch {
    return "selecionada";
  }
}

export const TEXTO_DA_COPIA: { readonly [R in ResultadoDaCopia]: string } = {
  copiada: "Copiada. Cole na conversa com o seu agente.",
  selecionada: "A mensagem ficou selecionada. Clique nela com o botão direito do mouse e escolha Copiar.",
};
