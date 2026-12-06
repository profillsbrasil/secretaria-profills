import { Check, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ROTULO_DO_PEDIDO_AO_AGENTE, type PedidoAoAgente as Pedido } from "../dominio";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { copiarMensagem, TEXTO_DA_COPIA, type ResultadoDaCopia } from "./copiar";

/** Quanto tempo o botão diz "Copiada" antes de voltar a "Copiar mensagem". */
const COPIADA_POR_MS = 4000;

function ambienteDoNavegador(bloco: HTMLElement | null) {
  const area = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  return {
    escrever: area?.writeText === undefined ? null : (texto: string) => area.writeText(texto),
    selecionar: () => {
      const selecao = window.getSelection();
      if (bloco === null || selecao === null) return;
      const trecho = document.createRange();
      trecho.selectNodeContents(bloco);
      selecao.removeAllRanges();
      selecao.addRange(trecho);
    },
    copiarSelecao: () => document.execCommand("copy"),
  };
}

/**
 * O conserto que passa pelo agente: o passo, "Mande esta mensagem para o seu agente:", a mensagem
 * num bloco com Copiar mensagem, e o que fazer depois. É o único lugar do painel que desenha um
 * `PedidoAoAgente`. `prefixo` põe "O que fazer:" antes do passo; `compacto` serve ao cartão do pé.
 */
export function PedidoAoAgente({ pedido, prefixo, compacto = false }: { pedido: Pedido; prefixo?: string; compacto?: boolean }) {
  const [copia, setCopia] = useState<ResultadoDaCopia | null>(null);
  const bloco = useRef<HTMLParagraphElement>(null);
  const id = useId();

  useEffect(() => {
    if (copia !== "copiada") return;
    const relogio = setTimeout(() => setCopia(null), COPIADA_POR_MS);
    return () => clearTimeout(relogio);
  }, [copia]);

  const copiar = async () => setCopia(await copiarMensagem(pedido.mensagem, ambienteDoNavegador(bloco.current)));

  return (
    <div data-pedido-ao-agente className={cn("flex flex-col gap-2 leading-snug", compacto ? "text-[12.5px]" : "text-sm")}>
      <p className="text-foreground">
        {prefixo && <span className="font-medium text-destaque">{prefixo} </span>}
        {pedido.passo}
      </p>
      <p id={`${id}-rotulo`} className="text-muted-foreground">
        {ROTULO_DO_PEDIDO_AO_AGENTE}
      </p>
      <p ref={bloco} aria-labelledby={`${id}-rotulo`} className="rounded-md border border-input bg-background px-3 py-2 text-pretty text-foreground select-all">
        {pedido.mensagem}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" variant="outline" size="sm" onClick={() => void copiar()}>
          {copia === "copiada" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copia === "copiada" ? "Copiada" : "Copiar mensagem"}
        </Button>
        <span role="status" className="min-w-0 flex-1 text-muted-foreground">
          {copia === null ? "" : TEXTO_DA_COPIA[copia]}
        </span>
      </div>
      {pedido.depois && <p className="text-foreground">{pedido.depois}</p>}
    </div>
  );
}
