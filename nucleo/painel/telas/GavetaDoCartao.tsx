import { LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import type { ErroOperacao } from "../../dominio";
import type { CartaoVisto } from "../../escritas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";
import { AlertaDeErro, Selo } from "../cartoes/Cartao";
import {
  FRASES_DO_ESTADO_FINAL,
  NOMES_DAS_ACOES_DE_ESCRITA,
  ROTULOS_DAS_ACOES_DO_CARTAO,
  acoesDaGaveta,
  avisoDasMarcasDoCartao,
  camposDoCartao,
  ehPrincipal,
  fraseDoPortao,
  podeSalvar,
  sinaisDoCartao,
  textoDoCliente,
  valoresDaEdicao,
  vistaDoBotao,
  type AcaoDeDecisao,
  type AcaoDoCartao,
  type PedidoEmCurso,
  type PortaoDoCrm,
  type VistaDoBotao,
} from "../aprovar";
import { NOMES_DOS_SINAIS } from "../conversas";
import { fraseDaOrigem } from "../revisao";
import { momento } from "../tempo";
import type { Aviso } from "../tarefas";
import { BotaoDoMotivo, CLASSE_DO_CAMPO_DE_TEXTO, api, useCarga } from "./comum";
import { BotaoFechar, CabecalhoDaGaveta, CampoDaFicha, CorpoDaGaveta, Ficha, Gaveta, GavetaCarregando, RodapeDaGaveta, passoParado, type PassoDaLista } from "./Gaveta";
import { TrechoDoCartao } from "./GavetasDasConversas";
import { TextoMarcado } from "./TextoMarcado";
import type { FilaDeAprovacao } from "./useFila";

/** A edição aberta: o texto de cada campo editável como o vendedor o deixou, e o erro que o servidor recusou. */
export interface EdicaoDaGaveta {
  readonly valores: Readonly<Record<string, string>>;
  readonly erro: ErroOperacao | null;
}

export interface PropsDoMiolo {
  readonly cartao: CartaoVisto;
  readonly agora: Date;
  readonly portao: PortaoDoCrm | null;
  readonly pedido: PedidoEmCurso | null;
  readonly edicao: EdicaoDaGaveta | null;
  /** Falha ao recarregar o cartão com a gaveta aberta. */
  readonly erroDeCarga?: ErroOperacao | null;
  /** O erro do último pedido feito daqui: a gaveta fica aberta e o diz no alto do corpo. */
  readonly alerta?: Aviso | null;
  /** Anterior e Próximo da lista de onde a gaveta abriu. Com a edição aberta, a faixa fica com os dois apagados. */
  readonly passo?: PassoDaLista | null;
  aoEditar(): void;
  aoCancelar(): void;
  aoSalvar(): void;
  aoMudarCampo(campo: string, texto: string): void;
  aoDecidir(acao: AcaoDeDecisao): void;
  /** Mostra, no lugar do cartão, as mensagens de onde ele saiu. */
  aoVerConversa(): void;
}

const ATENCAO = "rounded-lg bg-destaque/10 px-3 py-2.5 text-sm leading-snug text-foreground";

function Paragrafo({ children }: { children: ReactNode }) {
  return <p className={ATENCAO}>{children}</p>;
}

/**
 * O que pede atenção no topo do corpo, um parágrafo por caso. "Confira o texto" aparece só aqui, num bloco
 * com os sinais que acenderam: o cabeçalho não repete.
 */
function Atencoes({ cartao, portao }: { cartao: CartaoVisto; portao: PortaoDoCrm | null }) {
  const sinais = sinaisDoCartao(cartao.sinais);
  const { cliente } = cartao;
  const decide = cartao.estado === "rascunho" || cartao.estado === "falhou" || cartao.estado === "falhou_incerto";
  const erro = cartao.erro !== null && "mensagem" in cartao.erro ? cartao.erro : null;
  return (
    <>
      {cartao.confiraOTexto && (
        <div className={cn(ATENCAO, "flex flex-col gap-2")}>
          <p className="font-medium">Confira o texto</p>
          {sinais.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {sinais.map((sinal) => (
                <Selo key={sinal} tom="atencao" texto={NOMES_DOS_SINAIS[sinal]} />
              ))}
            </div>
          )}
          <p>O texto acendeu um sinal de atenção. Leia antes de aprovar.</p>
        </div>
      )}
      {cartao.confiraOCliente && <Paragrafo>A Secretária achou este cliente pelo número ou pelo e-mail da conversa. Confira se é este.</Paragrafo>}
      {cliente !== null && !cliente.conferido && <Paragrafo>A Secretária ainda não conferiu este cliente no CRM. Ao aprovar, ela confere e mostra o nome para você aprovar de novo.</Paragrafo>}
      {erro !== null && <AlertaDeErro erro={{ codigo: erro.codigo, mensagem: erro.mensagem, acao: erro.acao }} />}
      {decide && portao !== null && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-0 flex-[1_1_14rem] text-sm leading-snug">{fraseDoPortao(portao)}</p>
          <BotaoDoMotivo botao="conexoes" sincronizar={() => {}} sincronizando={false} />
        </div>
      )}
    </>
  );
}

function AlertaDoPedido({ aviso }: { aviso: Aviso }) {
  const mudou = aviso.tom === "mudou";
  return (
    <div role="alert" className={cn("rounded-lg border px-3 py-2.5 text-sm leading-snug", mudou ? "border-destaque/50" : "border-destructive/40")}>
      <p className={cn("font-medium", mudou ? "text-foreground" : "text-destructive")}>{aviso.texto}</p>
      {aviso.detalhe && <p className="text-muted-foreground">{aviso.detalhe}</p>}
    </div>
  );
}

/** De onde saiu o texto, só para ler, também na edição. Ver conversa existe só para o WhatsApp, o único que o painel lê. */
function LinhaDaOrigem({ cartao, aoVerConversa }: { cartao: CartaoVisto; aoVerConversa: () => void }) {
  const { origem } = cartao;
  if (origem === null) return null;
  return (
    <CampoDaFicha rotulo="Origem">
      <span className="flex flex-col items-start gap-2">
        <span>{fraseDaOrigem(origem)}</span>
        {origem.canal === "whatsapp" && (
          <Button variant="outline" onClick={aoVerConversa}>
            Ver conversa
          </Button>
        )}
      </span>
    </CampoDaFicha>
  );
}

/**
 * A leitura: cada campo numa ficha, os de texto inteiros, com cada caractere invisível marcado, e quando o
 * agente redigiu. Tudo é texto puro, nunca HTML nem link. Na edição, os campos de texto viram campo e os
 * outros seguem para ler. O cliente fica no cabeçalho.
 */
function Campos({ cartao, agora, edicao, aoMudarCampo, aoVerConversa, desabilitado }: { cartao: CartaoVisto; agora: Date; edicao: EdicaoDaGaveta | null; aoMudarCampo: PropsDoMiolo["aoMudarCampo"]; aoVerConversa: () => void; desabilitado: boolean }) {
  const base = useId();
  const campos = camposDoCartao(cartao);
  const editando = edicao !== null;
  const visiveis = campos.filter((campo) => (editando && campo.tipo !== "leitura") || campo.valor !== null);
  const aviso = editando ? null : avisoDasMarcasDoCartao(campos);
  if (!editando) {
    return (
      <>
        <Ficha>
          {visiveis.map((campo) => (
            <CampoDaFicha key={campo.campo} rotulo={campo.rotulo}>
              {campo.tipo === "leitura" ? campo.valor : <TextoMarcado texto={campo.valor ?? ""} />}
            </CampoDaFicha>
          ))}
          <CampoDaFicha rotulo="Redigido">Pelo agente, {momento(cartao.criadaEm, agora)}</CampoDaFicha>
          <LinhaDaOrigem cartao={cartao} aoVerConversa={aoVerConversa} />
        </Ficha>
        {aviso !== null && <p className="text-sm leading-snug text-muted-foreground">{aviso}</p>}
      </>
    );
  }
  return (
    <>
      {visiveis.map((campo) => {
        const id = `${base}-${campo.campo}`;
        if (campo.tipo !== "leitura") {
          const valor = edicao.valores[campo.campo] ?? "";
          return (
            <div key={campo.campo} className="flex flex-col gap-1.5">
              <Label htmlFor={id}>{campo.rotulo}</Label>
              {campo.tipo === "linha" ? (
                <Input id={id} value={valor} disabled={desabilitado} aria-required={campo.obrigatorio} onChange={(evento) => aoMudarCampo(campo.campo, evento.target.value)} />
              ) : (
                <textarea id={id} value={valor} rows={5} disabled={desabilitado} className={CLASSE_DO_CAMPO_DE_TEXTO} onChange={(evento) => aoMudarCampo(campo.campo, evento.target.value)} />
              )}
            </div>
          );
        }
        return (
          <Ficha key={campo.campo}>
            <CampoDaFicha rotulo={campo.rotulo}>{campo.valor}</CampoDaFicha>
          </Ficha>
        );
      })}
      {cartao.origem !== null && (
        <Ficha>
          <LinhaDaOrigem cartao={cartao} aoVerConversa={aoVerConversa} />
        </Ficha>
      )}
    </>
  );
}

/** `descritoPor` é o id do texto que diz, ao lado, por que o botão está desabilitado. */
export function BotaoDoCartao({ acao, vista, tamanho, descritoPor, aoClicar }: { acao: AcaoDoCartao; vista: VistaDoBotao; tamanho?: "sm"; descritoPor?: string; aoClicar: () => void }) {
  return (
    <Button variant={ehPrincipal(acao) ? "default" : "outline"} size={tamanho} disabled={vista.desabilitado} aria-describedby={descritoPor} onClick={aoClicar}>
      {vista.gravando && <LoaderCircle aria-hidden className="animate-spin" />}
      {vista.gravando ? "Gravando" : ROTULOS_DAS_ACOES_DO_CARTAO[acao]}
    </Button>
  );
}

/**
 * O cartão já carregado, dentro da gaveta: cabeçalho, corpo e rodapé. Quem o carrega e guarda a edição é
 * `GavetaDoCartao`; aqui só se desenha, para a tela poder ser conferida em cada estado.
 */
export function MioloDoCartao(props: PropsDoMiolo) {
  const { cartao, agora, portao, pedido, edicao } = props;
  const cliente = textoDoCliente(cartao.cliente);
  const idDoMotivo = useId();
  const { estado } = cartao;
  const final = estado === "gravando" || estado === "aprovado" || estado === "gravado" || estado === "descartado" ? estado : null;
  const contexto = { id: cartao.id, pedido, portao, salvarPode: edicao !== null && podeSalvar(cartao, edicao.valores) };
  const clicar = (acao: AcaoDoCartao) => {
    if (acao === "editar") props.aoEditar();
    else if (acao === "cancelar") props.aoCancelar();
    else if (acao === "salvar") props.aoSalvar();
    else if (acao === "aprovar" || acao === "descartar" || acao === "tentar_de_novo" || acao === "ja_esta_no_crm") props.aoDecidir(acao);
  };
  const acoes = acoesDaGaveta(estado, edicao !== null);
  // Salvar apagado diz por quê, escrito: a dica de um botão desabilitado não chega ao toque nem ao teclado.
  const semMudanca = edicao !== null && !contexto.salvarPode;
  const botao = (acao: AcaoDoCartao) => (
    <BotaoDoCartao key={acao} acao={acao} vista={vistaDoBotao(acao, contexto)} descritoPor={acao === "salvar" && semMudanca ? idDoMotivo : undefined} aoClicar={() => clicar(acao)} />
  );
  return (
    <>
      <CabecalhoDaGaveta
        titulo={NOMES_DAS_ACOES_DE_ESCRITA[cartao.tool]}
        apoio={cliente.cidade === null ? cliente.nome : `${cliente.nome} · ${cliente.cidade}`}
        passo={edicao === null ? props.passo : passoParado(props.passo ?? null)}
      />
      <CorpoDaGaveta>
        {props.alerta && <AlertaDoPedido aviso={props.alerta} />}
        {props.erroDeCarga && <AlertaDeErro erro={props.erroDeCarga} />}
        {final !== null && <p className="text-sm leading-snug text-muted-foreground">{FRASES_DO_ESTADO_FINAL[final]}</p>}
        <Atencoes cartao={cartao} portao={portao} />
        <Campos cartao={cartao} agora={agora} edicao={edicao} aoMudarCampo={props.aoMudarCampo} aoVerConversa={props.aoVerConversa} desabilitado={pedido !== null} />
        {edicao?.erro && <AlertaDeErro erro={edicao.erro} />}
      </CorpoDaGaveta>
      <RodapeDaGaveta
        esquerda={acoes.esquerda.length > 0 && acoes.esquerda.map(botao)}
        aviso={
          semMudanca && (
            <p id={idDoMotivo} className="text-sm leading-snug text-muted-foreground">
              Salvar fica disponível depois que você mudar o texto.
            </p>
          )
        }
      >{acoes.direita.length > 0 ? acoes.direita.map(botao) : <BotaoFechar />}</RodapeDaGaveta>
    </>
  );
}

/** Carrega o cartão, guarda a edição e liga o miolo à fila. A gaveta fica aberta enquanto ele não sai do pedido. */
function CartaoNaGaveta({ id, mudancas, fila, segurar, passo }: { id: string; mudancas: number; fila: FilaDeAprovacao; segurar: MutableRefObject<boolean>; passo: PassoDaLista | null }) {
  const [edicao, setEdicao] = useState<EdicaoDaGaveta | null>(null);
  const [alerta, setAlerta] = useState<Aviso | null>(null);
  // A conversa de onde o cartão saiu abre no lugar dele, na mesma gaveta: a edição e o lugar na fila ficam.
  const [lendoAConversa, setLendoAConversa] = useState(false);
  // O cartão que uma resposta trouxe (o salvo, ou `erro.atual` de um conflito) vale até chegar um mais novo.
  const [recebido, setRecebido] = useState<CartaoVisto | null>(null);
  // Com a edição aberta ou um pedido dela em curso, o `event: tarefas` não recarrega: o texto do vendedor não some.
  const congelada = edicao !== null || fila.pedido?.id === id;
  const gatilho = useRef(mudancas);
  if (!congelada) gatilho.current = mudancas;
  const carga = useCarga(`escrita:${id}`, () => api.verEscrita(id), gatilho.current);
  const cartao = recebido !== null && (carga.dados === null || recebido.versao >= carga.dados.versao) ? recebido : carga.dados;

  useEffect(() => {
    if (cartao !== null) fila.marcarAberto(cartao.id, cartao.versao, cartao.hash);
  }, [cartao?.id, cartao?.versao, cartao?.hash]);

  const comMudanca = cartao !== null && edicao !== null && podeSalvar(cartao, edicao.valores);
  useEffect(() => {
    segurar.current = comMudanca;
    return () => {
      segurar.current = false;
    };
  }, [comMudanca]);

  if (cartao === null) return <GavetaCarregando titulo="Cartão do agente" andamento="Abrindo o cartão." erro={carga.erro} passo={passo} />;
  if (lendoAConversa && cartao.origem !== null) {
    return <TrechoDoCartao origem={cartao.origem} quem={textoDoCliente(cartao.cliente).nome} passo={passoParado(passo)} voltar={() => setLendoAConversa(false)} />;
  }

  const salvar = async () => {
    if (edicao === null) return;
    setAlerta(null);
    const desfecho = await fila.editar(cartao, edicao.valores);
    if (desfecho === null) return;
    setAlerta(desfecho.avisoNaGaveta);
    if (desfecho.cartao !== null) setRecebido(desfecho.cartao);
    if (desfecho.erroNaGaveta !== null) setEdicao({ valores: edicao.valores, erro: desfecho.erroNaGaveta });
    else if (desfecho.fechaEdicao) setEdicao(null);
  };

  const decidir = async (acao: AcaoDeDecisao) => {
    setAlerta(null);
    const desfecho = await fila.decidir(cartao, acao, true);
    if (desfecho === null) return;
    setAlerta(desfecho.avisoNaGaveta);
    if (desfecho.cartao !== null) setRecebido(desfecho.cartao);
  };

  return (
    <MioloDoCartao
      cartao={cartao}
      alerta={alerta}
      agora={new Date()}
      portao={fila.portao}
      pedido={fila.pedido}
      edicao={edicao}
      erroDeCarga={carga.erro}
      passo={passo}
      aoEditar={() => setEdicao({ valores: valoresDaEdicao(cartao), erro: null })}
      aoCancelar={() => setEdicao(null)}
      aoSalvar={() => void salvar()}
      aoMudarCampo={(campo, texto) => setEdicao((atual) => (atual === null ? atual : { valores: { ...atual.valores, [campo]: texto }, erro: atual.erro }))}
      aoDecidir={(acao) => void decidir(acao)}
      aoVerConversa={() => setLendoAConversa(true)}
    />
  );
}

/**
 * A gaveta do cartão. Com texto mudado na edição, Esc e o véu não fecham: só Cancelar e Salvar saem dela.
 * Guarda o id do cartão, não o cartão: ela segue aberta enquanto ele grava e sai da fila de aprovação.
 */
export function GavetaDoCartao({ id, mudancas, fila, fechar, passo = null }: { id: string | null; mudancas: number; fila: FilaDeAprovacao; fechar: () => void; passo?: PassoDaLista | null }) {
  const ultimo = useRef<string | null>(null);
  const segurar = useRef(false);
  if (id !== null) ultimo.current = id;
  const mostrado = id ?? ultimo.current;
  return (
    <Gaveta aberta={id !== null} fechar={fechar} segurar={segurar}>
      {mostrado !== null && <CartaoNaGaveta key={mostrado} id={mostrado} mudancas={mudancas} fila={fila} segurar={segurar} passo={id === null ? null : passo} />}
    </Gaveta>
  );
}
