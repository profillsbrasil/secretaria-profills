import { Plus } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { diaEm, type Dia } from "../../dominio";
import type { EstadoDaTarefa, Tarefa } from "../../tarefas";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";
import { hashDaRota } from "../rota";
import { FECHADAS_POR_VEZ, lerNovaTarefa, recortarTarefas } from "../tarefas";
import { passoNaLista } from "../gaveta";
import { LinhaDaTarefa } from "./AcoesDaTarefa";
import { GavetaDaTarefa } from "./DetalheDaTarefa";
import type { PassoDaLista } from "./Gaveta";
import { AvisoFlutuante, CabecalhoDaTela, ErroDeCarga, api, useCarga, useExecutor, type Executor } from "./comum";
import { ListaEmColunas } from "./Lista";

const FILTROS: readonly { readonly estado: EstadoDaTarefa; readonly rotulo: string; readonly vazio: string }[] = [
  { estado: "aberta", rotulo: "Abertas", vazio: "Nenhuma tarefa aberta. Crie uma ou peça ao seu agente." },
  { estado: "concluida", rotulo: "Concluídas", vazio: "Nenhuma tarefa concluída ainda." },
  { estado: "descartada", rotulo: "Descartadas", vazio: "Nenhuma tarefa descartada." },
];

function Filtro({ atual, escolher }: { atual: EstadoDaTarefa; escolher: (estado: EstadoDaTarefa) => void }) {
  return (
    <div role="group" aria-label="Mostrar tarefas" className="inline-flex w-full rounded-lg border bg-sidebar p-1 sm:w-auto sm:self-start">
      {FILTROS.map(({ estado, rotulo }) => (
        <button
          key={estado}
          type="button"
          aria-pressed={atual === estado}
          onClick={() => escolher(estado)}
          className={cn(
            "h-11 flex-1 rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground sm:flex-none md:h-8",
            atual === estado && "bg-accent text-foreground",
          )}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );
}

function NovaTarefa({ hoje, executor, fechar }: { hoje: Dia; executor: Executor; fechar: () => void }) {
  const base = useId();
  const [campos, setCampos] = useState({ titulo: "", vence: "", cliente: "" });
  const [erro, setErro] = useState<string | null>(null);
  const idDoRascunho = useRef(crypto.randomUUID());

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const lido = lerNovaTarefa(campos, hoje, idDoRascunho.current);
    if (!lido.ok) {
      setErro(lido.mensagem);
      return;
    }
    setErro(null);
    const criou = await executor.executar(
      () => api.criar(lido.valor),
      () => ({ tom: "feito", texto: "Tarefa criada.", detalhe: null }),
    );
    if (criou) {
      idDoRascunho.current = crypto.randomUUID();
      setCampos({ titulo: "", vence: "", cliente: "" });
      fechar();
    }
  };

  const mudar = (campo: keyof typeof campos) => (e: { target: { value: string } }) => setCampos((atuais) => ({ ...atuais, [campo]: e.target.value }));

  return (
    <Card role="region" aria-label="Nova tarefa" className="gap-0 py-0">
      <form onSubmit={enviar} className="flex flex-col gap-4 px-5 py-5">
        <h2 className="text-base font-semibold">Nova tarefa</h2>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-titulo`}>Título</Label>
          <Input id={`${base}-titulo`} autoFocus value={campos.titulo} onChange={mudar("titulo")} placeholder="Ex.: mandar a proposta revisada" aria-invalid={erro !== null && campos.titulo.trim() === ""} />
        </div>
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${base}-vence`}>Prazo (opcional)</Label>
            <Input id={`${base}-vence`} type="date" min={hoje} value={campos.vence} onChange={mudar("vence")} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${base}-cliente`}>Cliente (opcional)</Label>
            <Input id={`${base}-cliente`} value={campos.cliente} onChange={mudar("cliente")} placeholder="Nome do cliente" />
          </div>
        </div>
        {erro && <p className="text-sm text-destructive">{erro}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={executor.ocupado}>
            Criar tarefa
          </Button>
          <Button type="button" variant="outline" onClick={fechar}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** As fechadas aparecem em partes, das mais novas para as mais antigas. Trocar o filtro volta à primeira parte. */
export function ListaDeTarefas({ tarefas, estado, rotulo, hoje, executor, ver }: { tarefas: readonly Tarefa[]; estado: EstadoDaTarefa; rotulo: string; hoje: Dia; executor: Executor; ver: (id: string) => void }) {
  const [limite, setLimite] = useState(FECHADAS_POR_VEZ);
  const { visiveis, restantes } = recortarTarefas(tarefas, estado, limite);
  return (
    <>
      <ListaEmColunas lista="tarefas" rotulo={rotulo}>
        {visiveis.map((tarefa) => (
          <LinhaDaTarefa key={tarefa.id} tarefa={tarefa} hoje={hoje} executor={executor} ver={() => ver(tarefa.id)} />
        ))}
      </ListaEmColunas>
      {restantes > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-3 md:px-5">
          <p className="text-sm text-muted-foreground tabular-nums">
            Mostrando {visiveis.length} de {tarefas.length}
          </p>
          <Button variant="outline" onClick={() => setLimite((atual) => atual + FECHADAS_POR_VEZ)}>
            Mostrar mais {Math.min(restantes, FECHADAS_POR_VEZ)}
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * A tela Tarefas. `aberta` é a tarefa da gaveta, que vem do hash: Ver tarefa e Anterior e Próximo
 * trocam o hash, e fechar volta a `#/tarefas`.
 */
export function Tarefas({ mudancas, nova, aberta }: { mudancas: number; nova: boolean; aberta: string | null }) {
  const [estado, setEstado] = useState<EstadoDaTarefa>("aberta");
  const carga = useCarga(`tarefas:${estado}`, () => api.listar(estado), mudancas);
  const executor = useExecutor(carga.recarregar);
  const hoje = diaEm(new Date());
  const filtro = FILTROS.find((f) => f.estado === estado)!;
  const fecharNova = () => window.location.replace(hashDaRota({ tela: "tarefas" }));
  const ver = (id: string) => window.location.replace(hashDaRota({ tela: "tarefa", id }));
  const tarefas = carga.dados?.tarefas ?? [];
  const vizinhos = aberta === null ? null : passoNaLista(tarefas, (tarefa) => tarefa.id === aberta);
  const passo: PassoDaLista | null =
    vizinhos === null
      ? null
      : {
          posicao: vizinhos.posicao,
          total: vizinhos.total,
          anterior: vizinhos.anterior === null ? null : () => vizinhos.anterior !== null && ver(vizinhos.anterior.id),
          proximo: vizinhos.proximo === null ? null : () => vizinhos.proximo !== null && ver(vizinhos.proximo.id),
        };

  return (
    <div className="flex flex-col gap-6">
      <CabecalhoDaTela
        titulo="Tarefas"
        descricao="Todas as suas tarefas, as que você criou e as que o seu agente sugeriu."
        acao={
          !nova && (
            <Button asChild>
              <a href={hashDaRota({ tela: "nova" })}>
                <Plus aria-hidden />
                Nova tarefa
              </a>
            </Button>
          )
        }
      />
      {nova && <NovaTarefa hoje={hoje} executor={executor} fechar={fecharNova} />}
      <Filtro atual={estado} escolher={setEstado} />
      {carga.erro && <ErroDeCarga erro={carga.erro} tentar={carga.recarregar} />}
      {carga.dados !== null && (
        <Card className="gap-0 overflow-hidden py-0">
          {carga.dados.tarefas.length === 0 ? (
            <p className="px-5 py-6 text-[15px] text-muted-foreground">{filtro.vazio}</p>
          ) : (
            <ListaDeTarefas key={estado} tarefas={tarefas} estado={estado} rotulo={`Tarefas ${filtro.rotulo.toLowerCase()}`} hoje={hoje} executor={executor} ver={ver} />
          )}
        </Card>
      )}
      <GavetaDaTarefa id={aberta} mudancas={mudancas} executor={executor} passo={passo} fechar={fecharNova} />
      <AvisoFlutuante aviso={executor.aviso} fechar={executor.fecharAviso} />
    </div>
  );
}
