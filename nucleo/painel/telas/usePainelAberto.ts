import { useEffect, useRef } from "react";
import { AVISO_A_CADA_MS, deveAvisarPainelAberto } from "../painel-aberto";
import { api } from "./comum";
import { useAbaVisivel } from "./useQrAoAbrir";

/** Avisa o servidor de que o painel está na frente: ao carregar, ao voltar para a aba e a cada minuto. A regra está em `deveAvisarPainelAberto`. */
export function usePainelAberto(): void {
  const visivel = useAbaVisivel();
  const ultimo = useRef<number | null>(null);
  useEffect(() => {
    if (!visivel) return;
    const avisar = () => {
      const agoraMs = Date.now();
      if (!deveAvisarPainelAberto({ visivel: document.visibilityState === "visible", ultimoAvisoMs: ultimo.current, agoraMs })) return;
      ultimo.current = agoraMs;
      void api.painelAberto();
    };
    avisar();
    const relogio = setInterval(avisar, AVISO_A_CADA_MS);
    return () => clearInterval(relogio);
  }, [visivel]);
}
