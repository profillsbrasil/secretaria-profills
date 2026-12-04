import { CalendarClock, CalendarDays, Check, ChevronDown, Eye, RotateCcw, Trash2 } from "lucide-react";
import { useId, useReducer, useState, type FormEvent, type ReactNode } from "react";
import type { Dia } from "../../dominio";
import type { Tarefa } from "../../tarefas";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { PedidoDaTarefa } from "../api";
import { hashDaRota } from "../rota";
import { DIAS_DE_ADIAR, PASSO_FECHADO, avisoDoFeito, pedidoDeAdiar, pedidoDoPasso, reduzirPasso, rotuloDeAdiar, somarDias } from "../tarefas";
import { SeloDoAgente, SeloDoEstado, SeloDoPrazo, api, type Executor } from "./comum";
import { LinhaEmColunas } from "./Lista";

export interface PropsDasAcoes {
  readonly tarefa: Tarefa;
  readonly hoje: Dia;
  readonly executor: Executor;
}

/** Envia o pedido pela API e devolve se deu certo. Conflito e erro viram aviso no `executor`. */
function enviar(executor: Executor, tarefa: Tarefa, pedido: PedidoDaTarefa, hoje: Dia): Promise<boolean> {
  return executor.executar(
    () => api.agir(tarefa.id, pedido),
    (resposta) => avisoDoFeito(pedido, resposta, hoje),
  );
}

/** Descartar mostra o aviso com "Desfazer", que reabre a tarefa com a versão que o descarte devolveu. */
function descartar(executor: Executor, tarefa: Tarefa, hoje: Dia): Promise<boolean> {
  const pedido: PedidoDaTarefa = { acao: "descartar", corpo: { versao: tarefa.versao } };
  return executor.executar(
    () => api.agir(tarefa.id, pedido),
    (resposta) => ({
      ...avisoDoFeito(pedido, resposta, hoje),
      desfazer: () => void enviar(executor, resposta.tarefa, { acao: "reabrir", corpo: { versao: resposta.tarefa.versao } }, hoje),
    }),
  );
}

const ROTULO_DA_DATA = "Escolher outra data";

/**
 * Os botões e o passo aberto de uma tarefa, separados para quem chama pôr cada um no seu lugar.
 * Na `linha`, Adiar 1 dia fica à vista e os outros prazos abrem na seta ao lado; no `detalhe`, cada
 * prazo é um botão. A ação principal vai por último e em destaque.
 */
export function useAcoesDaTarefa({ tarefa, hoje, executor, arranjo }: PropsDasAcoes & { readonly arranjo: "detalhe" | "linha" }): {
  readonly botoes: ReactNode;
  readonly passo: ReactNode;
} {
  const [passo, despachar] = useReducer(reduzirPasso, PASSO_FECHADO);
  const [erro, setErro] = useState<string | null>(null);
  const base = useId();
  const ocupado = executor.ocupado;

  const confirmar = async (semProximo = false) => {
    const lido = pedidoDoPasso(passo, tarefa, hoje, semProximo);
    if (!lido.ok) {
      setErro(lido.mensagem);
      return;
    }
    setErro(null);
    if (await enviar(executor, tarefa, lido.valor, hoje)) despachar({ tipo: "fechar" });
  };

  const aoEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    void confirmar();
  };

  const abrir = (tipo: "abrir_concluir" | "abrir_adiar") => {
    setErro(null);
    despachar(tipo === "abrir_concluir" ? { tipo } : { tipo, sugestao: somarDias(hoje, 1) });
  };

  // O prazo direto fecha o passo que estivesse aberto: o que vale é o clique.
  const adiar = async (dias: number) => {
    setErro(null);
    if (await enviar(executor, tarefa, pedidoDeAdiar(tarefa, hoje, dias), hoje)) despachar({ tipo: "fechar" });
  };

  const naLinha = arranjo === "linha";
  const botaoConcluir = (
    <Button key="concluir" size="sm" disabled={ocupado} aria-expanded={passo.tipo === "concluir"} onClick={() => abrir("abrir_concluir")}>
      <Check aria-hidden />
      Concluir
    </Button>
  );
  const botaoDeDias = (dias: number, classe?: string) => (
    <Button key={`adiar-${dias}`} variant="outline" size="sm" className={classe} disabled={ocupado} onClick={() => void adiar(dias)}>
      <CalendarClock aria-hidden />
      {rotuloDeAdiar(dias)}
    </Button>
  );
  const botaoAdiar = naLinha ? (
    <div key="adiar" className="inline-flex">
      {botaoDeDias(1, "rounded-r-none")}
      <DropdownMenu modal={false}>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="rounded-l-none border-l-0 px-2" disabled={ocupado} aria-label="Adiar mais dias">
                  <ChevronDown aria-hidden />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Adiar mais dias</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <DropdownMenuContent align="end">
          {DIAS_DE_ADIAR.slice(1).map((dias) => (
            <DropdownMenuItem key={dias} onSelect={() => void adiar(dias)}>
              <CalendarClock aria-hidden />
              {rotuloDeAdiar(dias)}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => abrir("abrir_adiar")}>
            <CalendarDays aria-hidden />
            {ROTULO_DA_DATA}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ) : (
    [
      ...DIAS_DE_ADIAR.map((dias) => botaoDeDias(dias)),
      <Button key="outra-data" variant="outline" size="sm" disabled={ocupado} aria-expanded={passo.tipo === "adiar"} onClick={() => abrir("abrir_adiar")}>
        <CalendarDays aria-hidden />
        {ROTULO_DA_DATA}
      </Button>,
    ]
  );
  const botaoDescartar = (
    <Button key="descartar" variant="outline" size="sm" disabled={ocupado} onClick={() => void descartar(executor, tarefa, hoje)}>
      <Trash2 aria-hidden />
      Descartar
    </Button>
  );
  const botoes = [botaoDescartar, botaoAdiar, botaoConcluir];

  const aberto = (
    <>
      {passo.tipo === "concluir" && (
        <form onSubmit={aoEnviar} className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3.5" aria-label="Concluir a tarefa">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${base}-proximo`}>Qual é o próximo passo?</Label>
            <Input
              id={`${base}-proximo`}
              autoFocus
              value={passo.proximo}
              placeholder="Ex.: ligar para confirmar a visita"
              aria-invalid={erro !== null}
              onChange={(e) => despachar({ tipo: "proximo", texto: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:max-w-56">
            <Label htmlFor={`${base}-vence`}>Para quando (opcional)</Label>
            <Input id={`${base}-vence`} type="date" min={hoje} value={passo.vence} onChange={(e) => despachar({ tipo: "vence", texto: e.target.value })} />
          </div>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
          <div className={naLinha ? "flex flex-wrap justify-end gap-2" : "flex flex-wrap gap-2"}>
            {naLinha ? (
              <>
                <Button type="button" variant="outline" disabled={ocupado} onClick={() => despachar({ tipo: "fechar" })}>
                  Cancelar
                </Button>
                <Button type="button" variant="outline" disabled={ocupado} onClick={() => void confirmar(true)}>
                  Concluir sem próximo passo
                </Button>
                <Button type="submit" disabled={ocupado}>
                  Concluir e criar o próximo
                </Button>
              </>
            ) : (
              <>
                <Button type="submit" disabled={ocupado}>
                  Concluir e criar o próximo
                </Button>
                <Button type="button" variant="outline" disabled={ocupado} onClick={() => void confirmar(true)}>
                  Concluir sem próximo passo
                </Button>
                <Button type="button" variant="outline" disabled={ocupado} onClick={() => despachar({ tipo: "fechar" })}>
                  Cancelar
                </Button>
              </>
            )}
          </div>
        </form>
      )}

      {passo.tipo === "adiar" && (
        <form onSubmit={aoEnviar} className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3.5" aria-label="Adiar a tarefa">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${base}-para`}>Para quando?</Label>
            <Input
              id={`${base}-para`}
              type="date"
              min={hoje}
              className="sm:w-48"
              value={passo.para}
              aria-invalid={erro !== null}
              onChange={(e) => despachar({ tipo: "para", texto: e.target.value })}
            />
          </div>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
          <div className={naLinha ? "flex flex-wrap justify-end gap-2" : "flex flex-wrap gap-2"}>
            {naLinha ? (
              <>
                <Button type="button" variant="outline" disabled={ocupado} onClick={() => despachar({ tipo: "fechar" })}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={ocupado}>
                  Adiar
                </Button>
              </>
            ) : (
              <>
                <Button type="submit" disabled={ocupado}>
                  Adiar
                </Button>
                <Button type="button" variant="outline" disabled={ocupado} onClick={() => despachar({ tipo: "fechar" })}>
                  Cancelar
                </Button>
              </>
            )}
          </div>
        </form>
      )}
    </>
  );

  return { botoes, passo: passo.tipo === "fechado" ? null : aberto };
}

/** Concluir, adiar e descartar de uma tarefa aberta. Concluir e adiar abrem um passo curto embaixo dos botões. */
export function AcoesDaTarefa(props: PropsDasAcoes) {
  const { botoes, passo } = useAcoesDaTarefa({ ...props, arranjo: "detalhe" });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">{botoes}</div>
      {passo}
    </div>
  );
}

/** Concluída e descartada só voltam pelo vendedor, aqui. */
export function BotaoDeReabrir({ tarefa, hoje, executor }: PropsDasAcoes) {
  return (
    <Button
      variant="outline"
      disabled={executor.ocupado}
      onClick={() => void enviar(executor, tarefa, { acao: "reabrir", corpo: { versao: tarefa.versao } }, hoje)}
    >
      <RotateCcw aria-hidden />
      Reabrir
    </Button>
  );
}

/** A linha da tarefa, a mesma em Fazer hoje, Sem data e Tarefas: Ver tarefa e, com ela aberta, Descartar, Adiar e Concluir. */
export function LinhaDaTarefa({ tarefa, hoje, executor }: { tarefa: Tarefa; hoje: Dia; executor: Executor }) {
  const { botoes, passo } = useAcoesDaTarefa({ tarefa, hoje, executor, arranjo: "linha" });
  const aberta = tarefa.estado === "aberta";
  return (
    <LinhaEmColunas
      lista="tarefas"
      celulas={[
        <>
          <p className="line-clamp-2">{tarefa.titulo}</p>
          {tarefa.origem === "agente" && (
            <div className="mt-1.5">
              <SeloDoAgente />
            </div>
          )}
        </>,
        <>
          {tarefa.clienteNome !== null && <p>{tarefa.clienteNome}</p>}
          {tarefa.propostaCodigo !== null && <p>Proposta {tarefa.propostaCodigo}</p>}
        </>,
        aberta ? <SeloDoPrazo venceEm={tarefa.venceEm} hoje={hoje} /> : <SeloDoEstado estado={tarefa.estado} />,
      ]}
      acoes={
        <>
          <Button variant="outline" size="sm" asChild>
            <a href={hashDaRota({ tela: "tarefa", id: tarefa.id })}>
              <Eye aria-hidden />
              Ver tarefa
            </a>
          </Button>
          {aberta && botoes}
        </>
      }
      embaixo={aberta && passo}
    />
  );
}
