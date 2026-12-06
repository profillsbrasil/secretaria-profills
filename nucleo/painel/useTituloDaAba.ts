import { useEffect, useRef } from "react";
import { CHAMADA_DURA_MS, PISCA_A_CADA_MS, tituloNaChamada } from "./chamada";

/**
 * Põe `base` no título da aba e, a cada chamada nova (`chamadas` sobe), pisca o título até a janela ganhar o foco
 * ou a chamada acabar. A chamada que chega com a janela já em foco não pisca: o vendedor está olhando.
 */
export function useTituloDaAba(base: string, chamadas: number): void {
  const baseAtual = useRef(base);
  const piscando = useRef(false);

  useEffect(() => {
    baseAtual.current = base;
    if (!piscando.current) document.title = base;
  }, [base]);

  useEffect(() => {
    if (chamadas === 0 || document.hasFocus()) return;
    const desde = performance.now();
    const reduzirMovimento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    piscando.current = true;
    const pintar = () => {
      const decorridoMs = performance.now() - desde;
      document.title = tituloNaChamada({ base: baseAtual.current, decorridoMs, reduzirMovimento });
      if (decorridoMs >= CHAMADA_DURA_MS) parar();
    };
    const relogio = setInterval(pintar, PISCA_A_CADA_MS);
    function parar() {
      clearInterval(relogio);
      window.removeEventListener("focus", parar);
      piscando.current = false;
      document.title = baseAtual.current;
    }
    window.addEventListener("focus", parar);
    pintar();
    return parar;
  }, [chamadas]);
}
