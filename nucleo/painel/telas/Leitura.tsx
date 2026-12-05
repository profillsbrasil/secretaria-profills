import { LoaderCircle, RefreshCw } from "lucide-react";
import type { EstadoPainel } from "../../dominio";
import type { MeuDiaDoPainel } from "../../tarefas";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fontesDaLeitura, type SeloDaLeitura } from "../leitura";
import { Ponto } from "../Navegacao";

/**
 * O selo no alto do Meu dia: o ponto, há quanto tempo o CRM foi lido e Sincronizar. Aberto, a idade de
 * cada fonte e Sincronizar agora, que roda a mesma rodada do agente, com o andamento no botão.
 */
export function SeloDaLeituraNaTela({
  selo,
  dia,
  estado,
  rotulo,
  sincronizar,
}: {
  selo: SeloDaLeitura;
  dia: MeuDiaDoPainel;
  estado: EstadoPainel | null;
  /** O rótulo de Sincronizar agora: "Sincronizar agora", ou o andamento da rodada. */
  rotulo: string;
  sincronizar: () => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="rounded-full" aria-live="polite">
          {selo.rodando ? <LoaderCircle aria-hidden className="animate-spin" /> : <Ponto tom={selo.tom} />}
          <span className="tabular-nums">{selo.texto}</span>
          {!selo.rodando && (
            <>
              <span aria-hidden className="text-muted-foreground">
                ·
              </span>
              <RefreshCw aria-hidden />
              Sincronizar
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] gap-0 p-0">
        <ul aria-label="Idade de cada fonte" className="divide-y border-b">
          {fontesDaLeitura(dia, estado, new Date()).map((fonte) => (
            <li key={fonte.chave} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
              <span>{fonte.nome}</span>
              <span className="text-right text-muted-foreground tabular-nums">{fonte.detalhe}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-3 px-4 py-3.5 text-sm text-muted-foreground">
          {selo.crmFalhou && <p className="text-foreground">O CRM não respondeu na última sincronização. As listas do CRM são a leitura anterior.</p>}
          <p>Com esta aba aberta, a Secretária lê de novo sozinha quando a leitura passa de 30 minutos.</p>
          <Button variant="outline" disabled={selo.rodando} onClick={sincronizar}>
            {selo.rodando ? <LoaderCircle aria-hidden className="animate-spin" /> : <RefreshCw aria-hidden />}
            {rotulo}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
