import { LoaderCircle } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { diaEm, type Dia } from "../../dominio";
import type { Nota, Tarefa } from "../../tarefas";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { AlertaDeErro } from "../cartoes/Cartao";
import { lerNota } from "../tarefas";
import { momento } from "../tempo";
import { BotaoDeReabrir, useAcoesDaTarefa } from "./AcoesDaTarefa";
import { CLASSE_DO_CAMPO_DE_TEXTO, SeloDoAgente, SeloDoEstado, SeloDoPrazo, api, useCarga, type Executor } from "./comum";
import { CabecalhoDaGaveta, CampoDaFicha, CorpoDaGaveta, Ficha, Gaveta, ROTULO_DE_SECAO, RodapeDaGaveta, type PassoDaLista } from "./Gaveta";

const AUTORES = { vendedor: "Você", agente: "Agente" } as const;

/** As notas da mais antiga para a mais nova. O texto vai como texto, com as quebras de linha do autor. */
export function ListaDeNotas({ notas, agora }: { notas: readonly Nota[]; agora: Date }) {
  if (notas.length === 0) return <p className="text-[15px] text-muted-foreground">Nenhuma nota ainda.</p>;
  return (
    <ol className="flex flex-col gap-4">
      {notas.map((nota) => (
        <li key={nota.id} className="flex flex-col gap-1 border-l-2 pl-3">
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{AUTORES[nota.autor]}</span> · {momento(nota.criadaEm, agora)}
          </p>
          <p className="leading-relaxed break-words whitespace-pre-wrap">{nota.texto}</p>
          {nota.proximoPasso !== null && (
            <p className="leading-snug break-words whitespace-pre-wrap text-muted-foreground">
              <span className="font-medium text-foreground">Próximo passo: </span>
              {nota.proximoPasso}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function Anotar({ id, executor }: { id: string; executor: Executor }) {
  const base = useId();
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const lido = lerNota(texto);
    if (!lido.ok) {
      setErro(lido.mensagem);
      return;
    }
    setErro(null);
    const salvou = await executor.executar(
      () => api.agir(id, { acao: "anotar", corpo: { texto: lido.valor } }),
      () => ({ tom: "feito", texto: "Nota salva.", detalhe: null }),
    );
    if (salvou) setTexto("");
  };

  return (
    <form onSubmit={enviar} className="flex flex-col gap-2">
      <Label htmlFor={`${base}-nota`}>Anotar</Label>
      <textarea
        id={`${base}-nota`}
        className={CLASSE_DO_CAMPO_DE_TEXTO}
        value={texto}
        placeholder="O que aconteceu, o que o cliente disse"
        aria-invalid={erro !== null}
        onChange={(e) => setTexto(e.target.value)}
      />
      {erro && <p className="text-sm text-destructive">{erro}</p>}
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={executor.ocupado}>
          Salvar nota
        </Button>
      </div>
    </form>
  );
}

/** A tarefa já carregada: prazo, cliente e origem em ficha, as notas, Anotar e, no rodapé, as ações dela. */
export function MioloDaTarefa({ tarefa, notas, hoje, executor, passo }: { tarefa: Tarefa; notas: readonly Nota[]; hoje: Dia; executor: Executor; passo: PassoDaLista | null }) {
  const { botoes, passo: passoAberto } = useAcoesDaTarefa({ tarefa, hoje, executor, arranjo: "detalhe" });
  const [descartar, ...outros] = botoes;
  const aberta = tarefa.estado === "aberta";
  return (
    <>
      <CabecalhoDaGaveta tipo="Tarefa" titulo={tarefa.titulo} passo={passo} />
      <CorpoDaGaveta>
        {aberta && passoAberto}
        <Ficha>
          <CampoDaFicha rotulo="Prazo">{aberta ? <SeloDoPrazo venceEm={tarefa.venceEm} hoje={hoje} /> : <SeloDoEstado estado={tarefa.estado} />}</CampoDaFicha>
          {tarefa.clienteNome !== null && <CampoDaFicha rotulo="Cliente">{tarefa.clienteNome}</CampoDaFicha>}
          {tarefa.propostaCodigo !== null && <CampoDaFicha rotulo="Proposta">{tarefa.propostaCodigo}</CampoDaFicha>}
          {tarefa.origem === "agente" && (
            <CampoDaFicha rotulo="Origem">
              <SeloDoAgente />
            </CampoDaFicha>
          )}
        </Ficha>
        <section aria-labelledby={`notas-${tarefa.id}`} className="flex flex-col gap-3">
          <h3 id={`notas-${tarefa.id}`} className={ROTULO_DE_SECAO}>
            Notas <span className="tabular-nums">{notas.length}</span>
          </h3>
          <ListaDeNotas notas={notas} agora={new Date()} />
        </section>
        <Anotar id={tarefa.id} executor={executor} />
      </CorpoDaGaveta>
      {aberta ? (
        <RodapeDaGaveta esquerda={descartar}>{outros}</RodapeDaGaveta>
      ) : (
        <RodapeDaGaveta esquerda={<p className="text-sm text-muted-foreground">{tarefa.estado === "concluida" ? "Esta tarefa está concluída." : "Esta tarefa foi descartada."} Reabra para voltar a trabalhar nela.</p>}>
          <BotaoDeReabrir tarefa={tarefa} hoje={hoje} executor={executor} />
        </RodapeDaGaveta>
      )}
    </>
  );
}

/** Lê a tarefa e as notas. Cada ação recarrega a gaveta e, pelo `executor` de quem abriu, a lista embaixo. */
function TarefaNaGaveta({ id, mudancas, executor, passo }: { id: string; mudancas: number; executor: Executor; passo: PassoDaLista | null }) {
  const carga = useCarga(`tarefa:${id}`, () => api.ver(id), mudancas);
  const daGaveta: Executor = {
    ...executor,
    // O aviso do que deu certo sobe para o alto: embaixo ele cobriria o rodapé da gaveta.
    executar: async (fazer, feito) => {
      const deuCerto = await executor.executar(fazer, (resposta) => ({ ...feito(resposta), noTopo: true }));
      carga.recarregar();
      return deuCerto;
    },
  };
  const dados = carga.dados;
  if (dados === null) {
    return (
      <>
        <CabecalhoDaGaveta tipo="Tarefa" titulo="Abrindo a tarefa" passo={passo} />
        <CorpoDaGaveta>
          {carga.erro ? (
            <AlertaDeErro erro={carga.erro} />
          ) : (
            <p role="status" className="flex items-center gap-2 text-muted-foreground">
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
              Abrindo a tarefa.
            </p>
          )}
        </CorpoDaGaveta>
      </>
    );
  }
  return <MioloDaTarefa key={dados.tarefa.versao} tarefa={dados.tarefa} notas={dados.notas} hoje={diaEm(new Date())} executor={daGaveta} passo={passo} />;
}

/** A gaveta da tarefa, aberta do Meu dia ou de Tarefas. Ao fechar, mostra a última até a animação de saída acabar. */
export function GavetaDaTarefa({ id, mudancas, executor, passo, fechar }: { id: string | null; mudancas: number; executor: Executor; passo: PassoDaLista | null; fechar: () => void }) {
  const ultimo = useRef<string | null>(null);
  if (id !== null) ultimo.current = id;
  const mostrado = id ?? ultimo.current;
  return (
    <Gaveta aberta={id !== null} fechar={fechar}>
      {mostrado !== null && <TarefaNaGaveta key={mostrado} id={mostrado} mudancas={mudancas} executor={executor} passo={id === null ? null : passo} />}
    </Gaveta>
  );
}
