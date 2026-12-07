import { AudioLines, LoaderCircle } from "lucide-react";
import { useId, useRef, useState, type FormEvent, type MutableRefObject } from "react";
import type { ErroOperacao, EstadoDaTranscricao } from "../../dominio";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { criarApiDaTranscricao } from "../api";
import { momento } from "../tempo";
import { NOME_DA_TRANSCRICAO, seloDaTranscricao, textosDaGaveta } from "../transcricao";
import { CabecalhoDaGaveta, CorpoDaGaveta, Gaveta, RodapeDaGaveta } from "../telas/Gaveta";
import { LinhaEmColunas, ListaEmColunas } from "../telas/Lista";
import { AlertaDeErro, Selo } from "./Cartao";

const apiDaTranscricao = criarApiDaTranscricao();

/**
 * Recursos, em Conexões, abaixo dos cartões: uma linha por recurso opcional, em colunas, e a gaveta da chave.
 * Hoje é só a transcrição de áudio. "Conferindo" vale na linha e na gaveta enquanto o pedido de salvar anda.
 */
export function Recursos(props: { estado: EstadoDaTranscricao; agora: Date; livre: boolean; aberta: boolean; abrir: () => void; fechar: () => void }) {
  const [conferindo, setConferindo] = useState(false);
  const selo = seloDaTranscricao(props.estado, conferindo);
  const textos = textosDaGaveta(props.estado);
  return (
    <section aria-labelledby="recursos" className="flex flex-col gap-3">
      <div>
        <h2 id="recursos" className="text-lg font-semibold">
          Recursos
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Opcionais. Cada um pede uma chave, que o administrador do seu time entrega.</p>
      </div>
      <Card className="gap-0 overflow-hidden py-0">
        <ListaEmColunas lista="recursos" rotulo="Recursos">
          <LinhaEmColunas
            lista="recursos"
            celulas={[
              <div className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
                  <AudioLines aria-hidden className="size-5" />
                </span>
                <div className="min-w-0">
                  <p>{NOME_DA_TRANSCRICAO}</p>
                  <p className="text-sm font-normal text-muted-foreground">Transforma em texto os áudios do WhatsApp.</p>
                </div>
              </div>,
              <Selo tom={selo.tom} texto={selo.texto} />,
              props.estado.fase === "com_chave" ? (
                <>
                  <p className="font-mono text-foreground">Termina em {props.estado.final}</p>
                  <p>Adicionada {momento(props.estado.adicionadaEm, props.agora)}</p>
                </>
              ) : (
                <p>Peça a chave ao administrador do seu time.</p>
              ),
            ]}
            acoes={
              <Button variant={textos.trocando ? "outline" : "default"} aria-haspopup="dialog" disabled={!props.livre} onClick={props.abrir}>
                {textos.abrir}
              </Button>
            }
          />
        </ListaEmColunas>
      </Card>
      <GavetaDaChave estado={props.estado} livre={props.livre} aberta={props.aberta} fechar={props.fechar} conferindo={conferindo} setConferindo={setConferindo} />
    </section>
  );
}

interface PropsDaChave {
  estado: EstadoDaTranscricao;
  livre: boolean;
  fechar: () => void;
  conferindo: boolean;
  setConferindo: (conferindo: boolean) => void;
}

/** Esc e o clique no véu não fecham com chave digitada ou com a conferência andando. */
function GavetaDaChave(props: PropsDaChave & { aberta: boolean }) {
  const segurar = useRef(false);
  const { aberta, ...resto } = props;
  return (
    <Gaveta aberta={aberta} fechar={() => !props.conferindo && props.fechar()} segurar={segurar}>
      <ConteudoDaChave {...resto} segurar={segurar} />
    </Gaveta>
  );
}

/** O conteúdo da gaveta da chave. A chave fica só no campo, nunca no estado da tela, e o campo se esvazia ao mandar. */
export function ConteudoDaChave(props: PropsDaChave & { segurar: MutableRefObject<boolean> }) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [mostrar, setMostrar] = useState(false);
  const [temChave, setTemChave] = useState(false);
  const [erro, setErro] = useState<ErroOperacao | null>(null);
  const textos = textosDaGaveta(props.estado);
  props.segurar.current = temChave || props.conferindo;

  const limpar = () => {
    if (campo.current) campo.current.value = "";
    setTemChave(false);
    setMostrar(false);
    setErro(null);
  };

  const fechar = () => {
    if (props.conferindo) return;
    limpar();
    props.fechar();
  };

  const salvar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const chave = campo.current?.value.trim() ?? "";
    if (chave === "" || props.conferindo || !props.livre) return;
    setErro(null);
    props.setConferindo(true);
    const resposta = await apiDaTranscricao.salvarChave(chave);
    props.setConferindo(false);
    if (!resposta.ok) return setErro(resposta.erro);
    limpar();
    props.fechar();
  };

  return (
    <>
      <CabecalhoDaGaveta titulo="Chave de transcrição" apoio="Com a chave, a Secretária transforma em texto os áudios das suas conversas do WhatsApp." />
      <CorpoDaGaveta>
        <form id={id} onSubmit={(evento) => void salvar(evento)} noValidate className="flex flex-col gap-2.5">
          <Label htmlFor={`${id}-chave`}>Chave de transcrição</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={`${id}-chave`}
              ref={campo}
              type={mostrar ? "text" : "password"}
              className="min-w-0 flex-1 basis-56"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Cole a chave aqui"
              disabled={props.conferindo}
              aria-invalid={erro !== null}
              data-foco-inicial
              onChange={(evento) => setTemChave(evento.target.value.trim() !== "")}
            />
            <Button type="button" variant="outline" disabled={props.conferindo} onClick={() => setMostrar((atual) => !atual)}>
              {mostrar ? "Esconder" : "Mostrar"}
            </Button>
          </div>
          {textos.trocando && <p className="text-sm leading-snug text-muted-foreground">A chave atual continua valendo até você salvar a nova.</p>}
          {erro && <AlertaDeErro erro={erro} />}
        </form>
        <p className="rounded-lg bg-destaque/10 px-3 py-2.5 text-sm leading-snug">
          <span className="font-medium text-destaque">Não tem a chave? </span>
          Peça ao administrador do seu time na Profills. A chave entra só aqui: não mande a chave pelo chat do seu agente.
        </p>
      </CorpoDaGaveta>
      <RodapeDaGaveta
        aviso={
          props.conferindo && (
            <p role="status" className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
              Conferindo a chave…
            </p>
          )
        }
        esquerda={
          <Button variant="outline" disabled={props.conferindo} onClick={fechar}>
            Cancelar
          </Button>
        }
      >
        <Button type="submit" form={id} disabled={!props.livre || !temChave || props.conferindo}>
          {textos.salvar}
        </Button>
      </RodapeDaGaveta>
    </>
  );
}
