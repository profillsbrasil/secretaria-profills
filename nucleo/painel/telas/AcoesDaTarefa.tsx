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

/** O passo aberto: os campos dele, que quem chama põe no fim do conteúdo, e os botões, Cancelar à parte. */
export interface PassoDaTarefa {
  readonly campos: ReactNode;
  readonly cancelar: ReactNode;
  /** A confirmação, com a principal por último. */
  readonly confirmar: ReactNode;
}

/**
 * Os botões e o passo aberto de uma tarefa, separados para quem chama pôr cada um no seu lugar: na linha,
 * o passo abre embaixo dela; na gaveta, os campos vão para o fim do corpo e os botões do passo tomam o
 * rodapé. Adiar 1 dia fica à vista e os outros prazos abrem na seta ao lado. `tamanho` é o dos botões:
 * `sm` na linha, o padrão na gaveta.
 */
export function useAcoesDaTarefa({ tarefa, hoje, executor, tamanho }: PropsDasAcoes & { readonly tamanho: "sm" | "default" }): {
  readonly descartar: ReactNode;
  /** Adiar e Concluir, a principal por último. */
  readonly avancar: ReactNode;
  readonly passo: PassoDaTarefa | null;
} {
  const [passo, despachar] = useReducer(reduzirPasso, PASSO_FECHADO);
  const [erro, setErro] = useState<string | null>(null);
  const base = useId();
  const formulario = `${base}-passo`;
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

  const descartarBotao = (
    <Button variant="outline" size={tamanho} disabled={ocupado} onClick={() => void descartar(executor, tarefa, hoje)}>
      <Trash2 aria-hidden />
      Descartar
    </Button>
  );
  const avancar = (
    <>
      <div className="inline-flex">
        <Button variant="outline" size={tamanho} className="rounded-r-none" disabled={ocupado} onClick={() => void adiar(1)}>
          <CalendarClock aria-hidden />
          {rotuloDeAdiar(1)}
        </Button>
        <DropdownMenu modal={false}>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size={tamanho} className="rounded-l-none border-l-0 px-2" disabled={ocupado} aria-label="Adiar mais dias">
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
      <Button size={tamanho} disabled={ocupado} aria-expanded={passo.tipo === "concluir"} onClick={() => abrir("abrir_concluir")}>
        <Check aria-hidden />
        Concluir
      </Button>
    </>
  );

  const cancelar = (
    <Button type="button" variant="outline" disabled={ocupado} onClick={() => despachar({ tipo: "fechar" })}>
      Cancelar
    </Button>
  );
  const mensagem = erro && <p className="text-sm text-destructive">{erro}</p>;

  if (passo.tipo === "concluir") {
    return {
      descartar: descartarBotao,
      avancar,
      passo: {
        campos: (
          <form id={formulario} onSubmit={aoEnviar} className="flex flex-col gap-3" aria-label="Concluir a tarefa">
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
            {mensagem}
          </form>
        ),
        cancelar,
        confirmar: (
          <>
            <Button type="button" variant="outline" disabled={ocupado} onClick={() => void confirmar(true)}>
              Concluir sem próximo passo
            </Button>
            <Button type="submit" form={formulario} disabled={ocupado}>
              Concluir e criar o próximo
            </Button>
          </>
        ),
      },
    };
  }

  if (passo.tipo === "adiar") {
    return {
      descartar: descartarBotao,
      avancar,
      passo: {
        campos: (
          <form id={formulario} onSubmit={aoEnviar} className="flex flex-col gap-3" aria-label="Adiar a tarefa">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${base}-para`}>Para quando?</Label>
              <Input
                id={`${base}-para`}
                autoFocus
                type="date"
                min={hoje}
                className="sm:w-48"
                value={passo.para}
                aria-invalid={erro !== null}
                onChange={(e) => despachar({ tipo: "para", texto: e.target.value })}
              />
            </div>
            {mensagem}
          </form>
        ),
        cancelar,
        confirmar: (
          <Button type="submit" form={formulario} disabled={ocupado}>
            Adiar
          </Button>
        ),
      },
    };
  }

  return { descartar: descartarBotao, avancar, passo: null };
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
export function LinhaDaTarefa({ tarefa, hoje, executor, ver }: { tarefa: Tarefa; hoje: Dia; executor: Executor; ver: () => void }) {
  const { descartar, avancar, passo } = useAcoesDaTarefa({ tarefa, hoje, executor, tamanho: "sm" });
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
          <Button variant="outline" size="sm" onClick={ver}>
            <Eye aria-hidden />
            Ver tarefa
          </Button>
          {aberta && (
            <>
              {descartar}
              {avancar}
            </>
          )}
        </>
      }
      embaixo={
        aberta &&
        passo !== null && (
          <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3.5">
            {passo.campos}
            <div className="flex flex-wrap justify-end gap-2">
              {passo.cancelar}
              {passo.confirmar}
            </div>
          </div>
        )
      }
    />
  );
}
