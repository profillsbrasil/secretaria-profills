import { ArrowLeftRight, Check, ExternalLink, Eye, EyeOff, Mail, MessageSquare, Plus, UserX, Users } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { chaveDoItem, type CanalDeVinculo, type ClienteSemAtendimento, type Compromisso, type Dia, type DuvidaDeCliente, type EstadoPainel, type NaoClienteDoDia, type OndeEstaADuvida, type PropostaAberta } from "../../dominio";
import type { MeuDiaDoPainel as DadosDoDia } from "../../tarefas";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "cn";
import {
  SINCRONIZACAO_PARADA,
  atencaoDaProposta,
  blocoEscolhido,
  contador,
  diaVazio,
  explicacaoDoMotivo,
  FILTROS_DE_CANAL,
  filtroAplicado,
  itensFiltrados,
  limparFiltros,
  linhasSemLeitura,
  linkDoCrm,
  cidadeDoCliente,
  fantasiaDoCliente,
  horaDe,
  montarBlocos,
  resumoDaSincronizacao,
  rotuloDaSincronizacao,
  textoDaFaixa,
  textoDaVolta,
  textoDoCompromisso,
  textoDoEnvio,
  textoDosIgnorados,
  textoSemAtendimento,
  valorDaProposta,
  type AlvoDoDia,
  type BlocoMontado,
  type ContagemDoFiltro,
  type EstadoDaSincronizacao,
  type Explicacao,
  type FiltroDeCanal,
  type FiltrosPorBloco,
  type ItemDoDia,
  type ListaDoDia,
} from "../meu-dia";
import { gavetasDaLista, mesmaGaveta, passoNaLista, type GavetaDoDia } from "../gaveta";
import { seloDaLeitura } from "../leitura";
import { hashDaRota } from "../rota";
import { diaPorExtenso } from "../tarefas";
import {
  AVISO_DE_DESFEITO,
  alvoDaDuvida,
  avisoDoNaoClienteDesfeito,
  chaveDaDuvida,
  chaveDoNaoCliente,
  etiquetaDoCanal,
  frasePrincipalDoNaoCliente,
  recortarNaoClientes,
  textoDaEscolha,
  tituloDaConversa,
  tituloDoEmail,
  type AlvoDeVinculo,
  type RespostaDaEscolha,
} from "../conversas";
import { LinhaDaTarefa } from "./AcoesDaTarefa";
import { NOMES_DAS_ACOES_DE_ESCRITA, nomeDoTipoDeCompromisso, acoesDaLinha, nomeDoCliente, fraseDoPortao, motivoDoAprovar, selosDoCartao, vistaDoBotao, type AcaoDeDecisao, type AcaoDoCartao, type PortaoDoCrm } from "../aprovar";
import { AvisoFlutuante, BotaoDoMotivo, CabecalhoDaTela, ErroDeCarga, SeloDaLista, SelosDaConversa, api, useExecutor, type Carga, type Executor } from "./comum";
import { BotaoDoCartao, GavetaDoCartao } from "./GavetaDoCartao";
import { GavetaDaTarefa } from "./DetalheDaTarefa";
import { GavetaDoCompromisso } from "./GavetaDoCompromisso";
import { GavetaDosIgnorados } from "./GavetaDosIgnorados";
import type { PassoDaLista } from "./Gaveta";
import { SeloDaLeituraNaTela } from "./Leitura";
import { GavetasDasConversas, type AcoesDaGavetaDaConversa } from "./GavetasDasConversas";
import { LinhaEmColunas, ListaEmColunas } from "./Lista";
import { useFila, type FilaDeAprovacao } from "./useFila";


/** Abre a tela do CRM em outra aba. Link fora de `https` não vira botão. */
function AbrirNoCrm({ link }: { link: string | null }) {
  const seguro = linkDoCrm(link);
  if (seguro === null) return null;
  return (
    <Button variant="outline" size="sm" asChild>
      <a href={seguro} target="_blank" rel="noopener noreferrer">
        <ExternalLink aria-hidden />
        Abrir no CRM
      </a>
    </Button>
  );
}

/** O compromisso da agenda do CRM: só Ver compromisso. Mudar a agenda é pelo agente. */
function LinhaDoCompromisso({ compromisso, acoes }: { compromisso: Compromisso; acoes: AcoesDoDia }) {
  return (
    <LinhaEmColunas
      lista="agenda"
      celulas={[
        <span className="tabular-nums">{horaDe(compromisso.inicio)}</span>,
        <>
          <p className="text-[15px] font-medium text-foreground">{compromisso.titulo}</p>
          <p>{textoDoCompromisso(compromisso)}</p>
        </>,
        compromisso.cliente?.nome,
        nomeDoTipoDeCompromisso(compromisso.tipo),
      ]}
      acoes={
        <Button variant="outline" size="sm" onClick={() => acoes.verCompromisso(compromisso.id)}>
          <Eye aria-hidden />
          Ver compromisso
        </Button>
      }
    />
  );
}

export interface AcoesDoDia {
  readonly ocupado: boolean;
  /** Abre a gaveta da tarefa, com as notas e as ações dela. */
  verTarefa(id: string): void;
  /** Abre a gaveta do compromisso da agenda do CRM, pelo id dele no CRM. */
  verCompromisso(id: number): void;
  criarTarefa(alvo: AlvoDoDia): void;
  ignorar(alvo: AlvoDoDia, nome: string): void;
  desfazer(alvo: AlvoDoDia, nome: string): void;
  /** Abre a gaveta que lê a conversa sem cliente, com a escolha embaixo das mensagens. `chave` é a do item: o telefone, ou o id `e-...` do e-mail. */
  escolherCliente(canal: CanalDeVinculo, chave: string): void;
  /** Desfaz o "não é cliente" de um número ou endereço: a conversa volta a Responder com Qual cliente?, sem esperar a sincronização. */
  desfazerNaoCliente(alvo: AlvoDeVinculo): void;
  /** Trocar cliente: o confirmado volta a "Qual cliente?" na hora, com o cliente que era como candidato. */
  trocarCliente(alvo: AlvoDeVinculo): void;
  /** Abre a gaveta com as últimas mensagens de uma conversa do WhatsApp, as em quarentena junto, pelo telefone. */
  verConversa(telefone: string): void;
  /** Marca o número ou o endereço como não cliente, com o aviso no topo e o Desfazer. */
  naoCliente(alvo: AlvoDeVinculo): void;
  /** Abre a gaveta que lê o e-mail na hora, pelo id do item. */
  verEmail(id: string): void;
  /** O que a linha e a gaveta de um cartão da fila de aprovação compartilham. */
  readonly fila: FilaDeAprovacao;
}

/** O tamanho dos botões: `sm` na linha, o padrão no rodapé da gaveta. */
type Tamanho = "sm" | "default";

function BotaoCriarTarefa({ acoes, alvo, tamanho = "sm" }: { acoes: AcoesDoDia; alvo: AlvoDoDia; tamanho?: Tamanho }) {
  return (
    <Button size={tamanho} disabled={acoes.ocupado} onClick={() => acoes.criarTarefa(alvo)}>
      <Plus aria-hidden />
      Criar tarefa
    </Button>
  );
}

function BotaoIgnorar({ acoes, alvo, nome, tamanho = "sm" }: { acoes: AcoesDoDia; alvo: AlvoDoDia; nome: string; tamanho?: Tamanho }) {
  return (
    <Button variant="outline" size={tamanho} disabled={acoes.ocupado} onClick={() => acoes.ignorar(alvo, nome)}>
      <EyeOff aria-hidden />
      Ignorar por 7 dias
    </Button>
  );
}

function LinhaDaProposta({ proposta, acoes }: { proposta: PropostaAberta; acoes: AcoesDoDia }) {
  const valor = valorDaProposta(proposta);
  const faixa = textoDaFaixa(proposta.faixa);
  const atencao = atencaoDaProposta(proposta);
  const nome = `Proposta ${proposta.codigo}`;
  return (
    <LinhaEmColunas
      lista="propostas"
      celulas={[
        proposta.codigo,
        proposta.cliente.nome,
        <>
          <p>{textoDoEnvio(proposta.dias_desde_envio)}</p>
          {(faixa || atencao) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {faixa && <SeloDaLista>{faixa}</SeloDaLista>}
              {atencao && <SeloDaLista atencao>{atencao}</SeloDaLista>}
            </div>
          )}
        </>,
        <span className="tabular-nums">{valor}</span>,
      ]}
      acoes={
        <>
          <AbrirNoCrm link={proposta.link} />
          <BotaoIgnorar acoes={acoes} alvo={{ tipo: "proposta", id: proposta.id }} nome={nome} />
          <BotaoCriarTarefa acoes={acoes} alvo={{ tipo: "proposta", id: proposta.id }} />
        </>
      }
    />
  );
}

function LinhaDoCliente({ cliente, acoes }: { cliente: ClienteSemAtendimento; acoes: AcoesDoDia }) {
  const fantasia = fantasiaDoCliente(cliente);
  return (
    <LinhaEmColunas
      lista="sem-atendimento"
      celulas={[
        <>
          <p>{cliente.nome}</p>
          {fantasia !== null && <p className="text-sm font-normal text-muted-foreground">{fantasia}</p>}
        </>,
        cidadeDoCliente(cliente),
        textoSemAtendimento(cliente),
      ]}
      acoes={
        <>
          <BotaoIgnorar acoes={acoes} alvo={{ tipo: "cliente", id: cliente.id }} nome={cliente.nome} />
          <BotaoCriarTarefa acoes={acoes} alvo={{ tipo: "cliente", id: cliente.id }} />
        </>
      }
    />
  );
}

type ConversaDeResponder = Extract<ItemDoDia, { tipo: "responder" }>["conversa"];

type ConversaDaLinha = ConversaDeResponder | Extract<ItemDoDia, { tipo: "esperando" }>["conversa"];

/** O alvo de Ignorar e Criar tarefa: o canal e a chave do item. */
function alvoDaConversa(conversa: ConversaDaLinha): AlvoDoDia {
  return { tipo: "conversa", canal: conversa.canal, id: chaveDoItem(conversa) };
}

/** A ação principal da conversa: Escolher cliente quando falta o cliente, senão Criar tarefa. Sem endereço não há o que escolher, e Criar tarefa recusaria. */
function PrincipalDaConversa({ conversa, acoes, tamanho = "sm" }: { conversa: ConversaDaLinha; acoes: AcoesDoDia; tamanho?: Tamanho }) {
  if (conversa.canal === "email" && conversa.endereco === null) return null;
  if (conversa.vinculo !== "ambiguo") return <BotaoCriarTarefa acoes={acoes} alvo={alvoDaConversa(conversa)} tamanho={tamanho} />;
  return (
    <Button size={tamanho} disabled={acoes.ocupado} onClick={() => acoes.escolherCliente(conversa.canal, chaveDoItem(conversa))}>
      <Users aria-hidden />
      Escolher cliente
    </Button>
  );
}

/** O telefone ou o endereço da conversa, como as rotas de vínculo o pedem. `null` no e-mail sem endereço. */
function alvoDeVinculo(conversa: ConversaDaLinha): AlvoDeVinculo | null {
  if (conversa.canal === "whatsapp") return { canal: "whatsapp", chave: conversa.telefone };
  return conversa.endereco === null ? null : { canal: "email", chave: conversa.endereco };
}

/** Só na conversa cujo cliente o vendedor confirmou: volta a perguntar "Qual cliente?". */
function BotaoTrocarCliente({ conversa, acoes }: { conversa: ConversaDaLinha; acoes: AcoesDoDia }) {
  const alvo = alvoDeVinculo(conversa);
  if (conversa.vinculo !== "confirmado" || alvo === null) return null;
  return (
    <Button variant="outline" size="sm" disabled={acoes.ocupado} onClick={() => acoes.trocarCliente(alvo)}>
      <ArrowLeftRight aria-hidden />
      Trocar cliente
    </Button>
  );
}

/**
 * O rodapé da gaveta que lê uma conversa. No canto esquerdo, o que tira a conversa do Meu dia: Ignorar e,
 * quando falta o cliente, Não é cliente. À direita, Criar tarefa; sem cliente, a gaveta põe ali o
 * Confirmar da escolha, que ela mesma mostra.
 */
export function acoesDaConversaNaGaveta(conversa: ConversaDaLinha | DuvidaDeCliente, acoes: AcoesDoDia): AcoesDaGavetaDaConversa {
  // A conversa de Qual cliente? fora dos blocos não se ignora: Ignorar por 7 dias é só de Responder e de Esperando cliente.
  if ("onde" in conversa) {
    const alvo = alvoDaDuvida(conversa);
    return { esquerda: alvo !== null && <BotaoNaoCliente acoes={acoes} alvo={alvo} tamanho="default" />, direita: null };
  }
  const nome = conversa.cliente?.nome ?? (conversa.canal === "email" ? tituloDoEmail(conversa) : tituloDaConversa(conversa));
  const semCliente = conversa.vinculo === "ambiguo" ? alvoDeVinculo(conversa) : null;
  return {
    esquerda: (
      <>
        <BotaoIgnorar acoes={acoes} alvo={alvoDaConversa(conversa)} nome={nome} tamanho="default" />
        {semCliente !== null && <BotaoNaoCliente acoes={acoes} alvo={semCliente} tamanho="default" />}
      </>
    ),
    direita: semCliente === null && <PrincipalDaConversa conversa={conversa} acoes={acoes} tamanho="default" />,
  };
}

function BotaoNaoCliente({ acoes, alvo, tamanho = "sm" }: { acoes: AcoesDoDia; alvo: AlvoDeVinculo; tamanho?: Tamanho }) {
  return (
    <Button variant="outline" size={tamanho} disabled={acoes.ocupado} onClick={() => acoes.naoCliente(alvo)}>
      <UserX aria-hidden />
      Não é cliente
    </Button>
  );
}

/** Abre as últimas mensagens da conversa do WhatsApp, as em quarentena junto. */
function BotaoVerConversa({ acoes, telefone }: { acoes: AcoesDoDia; telefone: string }) {
  return (
    <Button variant="outline" size="sm" onClick={() => acoes.verConversa(telefone)}>
      <MessageSquare aria-hidden />
      Ver conversa
    </Button>
  );
}

/** Etiqueta do canal, entre o texto e as ações. Só com o filtro em "Tudo". */
function etiquetaDaLinha(conversa: Parameters<typeof etiquetaDoCanal>[0], mostrar: boolean): ReactNode {
  return mostrar && <SeloDaLista>{etiquetaDoCanal(conversa)}</SeloDaLista>;
}

/** Responder: o cliente do CRM, ou o contato ainda sem cliente. Nunca leva texto de mensagem nem corpo de e-mail. */
function LinhaDeResponder({ item, acoes, etiqueta }: { item: Extract<ItemDoDia, { tipo: "responder" }>; acoes: AcoesDoDia; etiqueta: boolean }) {
  const { conversa, titulo } = item;
  const alvo = alvoDaConversa(conversa);
  const nome = conversa.cliente === null ? titulo : conversa.cliente.nome;
  const ambiguo = conversa.vinculo === "ambiguo";
  return (
    <LinhaEmColunas
      lista="responder"
      celulas={[
        <>
          <p>{titulo}</p>
          {(etiqueta || ambiguo || conversa.em_quarentena) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {etiquetaDaLinha(conversa, etiqueta)}
              <SelosDaConversa ambiguo={ambiguo} emQuarentena={conversa.em_quarentena} />
            </div>
          )}
        </>,
        // Quebra em vez de cortar numa linha: a frase da mensagem ilegível e o "há quanto tempo" do e-mail não podem sumir no celular.
        conversa.canal === "email" ? <ApoioDoEmail apoio={item.apoio} /> : <p>{item.apoio}</p>,
      ]}
      acoes={
        <>
          {conversa.canal === "email" ? <BotaoVerEmail acoes={acoes} id={conversa.id} /> : <BotaoVerConversa acoes={acoes} telefone={conversa.telefone} />}
          <BotaoTrocarCliente conversa={conversa} acoes={acoes} />
          <BotaoIgnorar acoes={acoes} alvo={alvo} nome={nome} />
          <PrincipalDaConversa conversa={conversa} acoes={acoes} />
        </>
      }
    />
  );
}

function BotaoVerEmail({ acoes, id }: { acoes: AcoesDoDia; id: string }) {
  return (
    <Button variant="outline" size="sm" onClick={() => acoes.verEmail(id)}>
      <Mail aria-hidden />
      Ver e-mail
    </Button>
  );
}

/** O assunto e o há quanto tempo, em até duas linhas. */
function ApoioDoEmail({ apoio }: { apoio: string }) {
  return (
    <p className="line-clamp-2" title={apoio}>
      {apoio}
    </p>
  );
}

function LinhaDeEsperando({ item, acoes, etiqueta }: { item: Extract<ItemDoDia, { tipo: "esperando" }>; acoes: AcoesDoDia; etiqueta: boolean }) {
  const { conversa } = item;
  const alvo = alvoDaConversa(conversa);
  const emQuarentena = conversa.canal === "email" && conversa.em_quarentena;
  const ambiguo = conversa.vinculo === "ambiguo";
  return (
    <LinhaEmColunas
      lista="esperando-cliente"
      celulas={[
        <>
          <p>{item.titulo}</p>
          {(etiqueta || ambiguo || emQuarentena) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {etiquetaDaLinha(conversa, etiqueta)}
              <SelosDaConversa ambiguo={ambiguo} emQuarentena={emQuarentena} />
            </div>
          )}
        </>,
        conversa.canal === "email" ? <ApoioDoEmail apoio={item.apoio} /> : <p>{item.apoio}</p>,
      ]}
      acoes={
        <>
          {conversa.canal === "email" ? <BotaoVerEmail acoes={acoes} id={conversa.id} /> : <BotaoVerConversa acoes={acoes} telefone={conversa.telefone} />}
          <BotaoTrocarCliente conversa={conversa} acoes={acoes} />
          <BotaoIgnorar acoes={acoes} alvo={alvo} nome={item.titulo} />
          <PrincipalDaConversa conversa={conversa} acoes={acoes} />
        </>
      }
    />
  );
}

/**
 * Qual cliente?: o contato, quem ele pode ser e onde a conversa está. Ver conversa e Ver e-mail só com a conversa
 * guardada; Escolher cliente abre a mesma gaveta, que diz quando a Secretária não guardou a conversa.
 */
function LinhaDaDuvida({ item, acoes }: { item: Extract<ItemDoDia, { tipo: "duvida" }>; acoes: AcoesDoDia }) {
  const { duvida } = item;
  const alvo = alvoDaDuvida(duvida);
  let ver: ReactNode = null;
  let selo = "WhatsApp";
  if (duvida.canal === "email") {
    ver = duvida.id !== null && <BotaoVerEmail acoes={acoes} id={duvida.id} />;
    selo = duvida.conta === null ? "E-mail" : etiquetaDoCanal({ canal: "email", conta: duvida.conta });
  } else ver = duvida.conversa !== null && <BotaoVerConversa acoes={acoes} telefone={duvida.telefone} />;
  return (
    <LinhaEmColunas
      lista="qual-cliente"
      celulas={[
        <>
          <p>{item.titulo}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <SeloDaLista>{selo}</SeloDaLista>
          </div>
        </>,
        <p>{item.podeSer}</p>,
        <>
          {item.ultima !== null && <p>{item.ultima}</p>}
          <p className={cn(item.ultima !== null && "mt-0.5 text-xs text-fraco")}>{item.lugar}</p>
        </>,
      ]}
      acoes={
        alvo !== null && (
          <>
            {ver}
            <BotaoNaoCliente acoes={acoes} alvo={alvo} />
            <Button size="sm" disabled={acoes.ocupado} onClick={() => acoes.escolherCliente(duvida.canal, chaveDaDuvida(duvida))}>
              <Users aria-hidden />
              Escolher cliente
            </Button>
          </>
        )
      }
    />
  );
}

/**
 * O cartão da fila: Descartar, Ver o texto e Aprovar. O texto do payload nunca aparece aqui, só na gaveta. O
 * cliente quebra em duas linhas: o nome dele decide o OK. Aprovar desabilitado diz o motivo ao lado, escrito,
 * porque a dica de um botão desabilitado não chega ao toque nem ao teclado.
 */
function LinhaDoCartao({ item, acoes }: { item: Extract<ItemDoDia, { tipo: "aprovar" }>; acoes: AcoesDoDia }) {
  const { escrita, apoio } = item;
  const { fila } = acoes;
  const motivo = motivoDoAprovar(escrita, fila.abertos, fila.portao);
  const selos = selosDoCartao(escrita);
  const clicar = (acao: AcaoDoCartao) => (acao === "ver" ? fila.ver(escrita.id) : void fila.decidir(escrita, acao as AcaoDeDecisao));
  return (
    <LinhaEmColunas
      lista="aprovar"
      celulas={[
        <>
          <p>{NOMES_DAS_ACOES_DE_ESCRITA[escrita.tool]}</p>
          {selos.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {selos.map((selo) => (
                <SeloDaLista key={selo} atencao>
                  {selo}
                </SeloDaLista>
              ))}
            </div>
          )}
        </>,
        <p className="line-clamp-2">{nomeDoCliente(escrita.cliente)}</p>,
        apoio,
      ]}
      acoes={acoesDaLinha(escrita.estado).map((acao) => {
        const vista = vistaDoBotao(acao, { id: escrita.id, pedido: fila.pedido, portao: fila.portao, motivoDoAprovar: motivo });
        const idDoMotivo = `motivo-${escrita.id}`;
        return (
          <Fragment key={acao}>
            {vista.motivo !== null && (
              <span id={idDoMotivo} className="max-w-52 text-xs leading-snug text-muted-foreground @min-[60rem]:text-right">
                {vista.motivo}
              </span>
            )}
            <BotaoDoCartao acao={acao} tamanho="sm" vista={vista} descritoPor={vista.motivo === null ? undefined : idDoMotivo} aoClicar={() => clicar(acao)} />
          </Fragment>
        );
      })}
    />
  );
}

/** `etiqueta` põe a etiqueta do canal na linha de conversa: só quando o filtro de canal está em "Tudo". */
export function LinhaDoItem({ item, hoje, executor, acoes, etiqueta = false }: { item: ItemDoDia; hoje: Dia; executor: Executor; acoes: AcoesDoDia; etiqueta?: boolean }) {
  switch (item.tipo) {
    case "tarefa":
      return <LinhaDaTarefa tarefa={item.tarefa} hoje={hoje} executor={executor} ver={() => acoes.verTarefa(item.tarefa.id)} />;
    case "compromisso":
      return <LinhaDoCompromisso compromisso={item.compromisso} acoes={acoes} />;
    case "proposta":
      return <LinhaDaProposta proposta={item.proposta} acoes={acoes} />;
    case "cliente":
      return <LinhaDoCliente cliente={item.cliente} acoes={acoes} />;
    case "responder":
      return <LinhaDeResponder item={item} acoes={acoes} etiqueta={etiqueta} />;
    case "esperando":
      return <LinhaDeEsperando item={item} acoes={acoes} etiqueta={etiqueta} />;
    case "aprovar":
      return <LinhaDoCartao item={item} acoes={acoes} />;
    case "duvida":
      return <LinhaDaDuvida item={item} acoes={acoes} />;
  }
}

function CorpoNaoLido({ explicacao, sincronizar, sincronizando }: { explicacao: Explicacao; sincronizar: () => void; sincronizando: boolean }) {
  const { texto, acao, botao } = explicacao;
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-5 md:px-5">
      <div className="flex min-w-0 flex-[1_1_14rem] flex-col gap-1">
        <p className="text-[15px] font-medium">{texto}</p>
        <p className="text-sm text-muted-foreground">{acao}</p>
      </div>
      <div className="ml-auto">
        <BotaoDoMotivo botao={botao} sincronizar={sincronizar} sincronizando={sincronizando} />
      </div>
    </div>
  );
}

function DiaLivre() {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-5 md:px-5">
      <div className="flex min-w-0 flex-[1_1_14rem] flex-col gap-1">
        <p className="text-[15px] font-medium">Nada pendente hoje.</p>
        <p className="text-sm text-muted-foreground">Crie uma tarefa ou peça ao seu agente. Para conferir o CRM e o WhatsApp de novo, use Sincronizar, no alto da tela.</p>
      </div>
      <div className="ml-auto">
        <Button size="sm" asChild>
          <a href={hashDaRota({ tela: "nova" })}>
            <Plus aria-hidden />
            Criar tarefa
          </a>
        </Button>
      </div>
    </div>
  );
}

/** Tudo, WhatsApp e E-mail, cada um com a contagem da lista. O escolhido leva a borda na cor da ação. */
export function FiltroPorCanal({ contagem, escolhido, escolher }: { contagem: ContagemDoFiltro; escolhido: FiltroDeCanal; escolher: (filtro: FiltroDeCanal) => void }) {
  return (
    <div role="group" aria-label="Filtrar por canal" className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2.5 md:px-5">
      {FILTROS_DE_CANAL.map(({ id, rotulo }) => (
        <Button
          key={id}
          variant="outline"
          size="sm"
          aria-pressed={escolhido === id}
          // O escolhido se vê também pela forma (visto e peso), e o foco nele pinta um tom acima, já que o fundo dele é o do hover.
          className={cn(escolhido === id && "border-primary bg-accent font-semibold hover:bg-primary/20")}
          onClick={() => escolher(id)}
        >
          {escolhido === id && <Check aria-hidden />}
          {rotulo}
          <span className="text-muted-foreground tabular-nums">{contagem[id]}</span>
        </Button>
      ))}
    </div>
  );
}

interface PropsDaLista {
  readonly bloco: BlocoMontado;
  /** O filtro de canal escolhido neste bloco. */
  readonly filtro: FiltroDeCanal | undefined;
  readonly escolherFiltro: (filtro: FiltroDeCanal) => void;
  readonly dia: DadosDoDia;
  readonly tudoVazio: boolean;
  readonly executor: Executor;
  readonly acoes: AcoesDoDia;
  readonly sincronizar: () => void;
  readonly sincronizando: boolean;
  /** O CRM fora de `conectado` barra Aprovar: a frase aparece uma vez, na faixa de notas de Aprovar. */
  readonly portao: PortaoDoCrm | null;
  /** A última rodada não leu o CRM: o bloco do CRM diz que mostra a leitura anterior, com Sincronizar. */
  readonly crmFalhou: boolean;
}

function ListaDoBloco({ bloco, filtro, escolherFiltro, dia, tudoVazio, executor, acoes, sincronizar, sincronizando, portao, crmFalhou }: PropsDaLista) {
  const { definicao, conteudo } = bloco;
  const idDoTitulo = "titulo-da-lista-do-dia";
  const numero = contador(conteudo);
  const aplicado = filtroAplicado(conteudo, filtro);
  const visiveis = conteudo.leitura === "lido" ? itensFiltrados(conteudo.itens, aplicado) : [];
  const contagem = conteudo.leitura === "lido" ? conteudo.filtro : undefined;
  let corpo: ReactNode;
  if (conteudo.leitura === "nao_lido") corpo = <CorpoNaoLido explicacao={explicacaoDoMotivo(conteudo)} sincronizar={sincronizar} sincronizando={sincronizando} />;
  else if (visiveis.length > 0) {
    corpo = (
      <ListaEmColunas lista={definicao.id}>
        {visiveis.map((item) => (
          <LinhaDoItem key={item.chave} item={item} hoje={dia.hoje} executor={executor} acoes={acoes} etiqueta={contagem !== undefined && aplicado === "tudo"} />
        ))}
      </ListaEmColunas>
    );
  } else if (aplicado !== "tudo" && conteudo.leitura === "lido") corpo = <p className="px-4 py-5 text-[15px] text-muted-foreground md:px-5">{conteudo.vazioDoFiltro?.[aplicado]}</p>;
  else if (tudoVazio && definicao.id === "fazer-hoje") corpo = <DiaLivre />;
  else corpo = <p className="px-4 py-5 text-[15px] text-muted-foreground md:px-5">{definicao.vazio}</p>;

  const notas = conteudo.leitura === "lido" ? conteudo.notas : [];
  const avisoDoCrm = definicao.id === "aprovar" && portao !== null && visiveis.length > 0 ? portao : null;
  const leituraAnterior = crmFalhou && definicao.origem === "crm" && conteudo.leitura === "lido";
  return (
    <Card id="lista-do-dia" role="region" aria-labelledby={idDoTitulo} className="gap-0 overflow-hidden py-0">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-3 md:px-5">
        <h2 id={idDoTitulo} className="text-base font-semibold">
          {definicao.nome}
        </h2>
        <span className="text-sm text-muted-foreground tabular-nums">{numero.texto}</span>
        <span className="ml-auto text-right text-xs text-muted-foreground">{definicao.dica(dia)}</span>
      </header>
      {contagem !== undefined && <FiltroPorCanal contagem={contagem} escolhido={aplicado} escolher={escolherFiltro} />}
      {(notas.length > 0 || avisoDoCrm !== null || leituraAnterior) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-xs text-muted-foreground md:px-5">
          <div className="min-w-0 flex-[1_1_16rem]">
            {leituraAnterior && <p className="text-sm text-foreground">O CRM não respondeu na última sincronização. Esta lista é a leitura anterior.</p>}
            {notas.map((nota) => (
              <p key={nota}>{nota}</p>
            ))}
            {avisoDoCrm !== null && <p>{fraseDoPortao(avisoDoCrm)}</p>}
          </div>
          {(avisoDoCrm !== null || leituraAnterior) && (
            <div className="ml-auto">
              <BotaoDoMotivo botao={avisoDoCrm !== null ? "conexoes" : "sincronizar"} sincronizar={sincronizar} sincronizando={sincronizando} />
            </div>
          )}
        </div>
      )}
      {corpo}
    </Card>
  );
}

/**
 * Uma linha discreta por número ou endereço que o vendedor marcou como não cliente, com Desfazer, na
 * ordem do servidor. Fica até ele desfazer. Passando de 5, as 5 mais novas e "e mais N". Sem nenhum, não existe.
 */
export function NaoClientes({ itens, acoes }: { itens: readonly NaoClienteDoDia[]; acoes: AcoesDoDia }) {
  const { visiveis, restantes } = recortarNaoClientes(itens.flatMap((item) => {
    const alvo = chaveDoNaoCliente(item);
    return alvo === null ? [] : [{ item, alvo }];
  }));
  if (visiveis.length === 0) return null;
  return (
    <ul aria-label="Números e endereços que você disse que não são clientes" className="flex flex-col gap-2 text-sm text-muted-foreground">
      {visiveis.map(({ item, alvo }) => (
        <li key={`${alvo.canal}:${alvo.chave}`} className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="min-w-0 flex-[1_1_16rem] break-words">{frasePrincipalDoNaoCliente(item.canal === "email" ? { canal: "email", endereco: alvo.chave } : item)}</span>
          <Button variant="outline" size="sm" disabled={acoes.ocupado} onClick={() => acoes.desfazerNaoCliente(alvo)}>
            Desfazer
          </Button>
        </li>
      ))}
      {restantes > 0 && <li>e mais {restantes}</li>}
    </ul>
  );
}

/** Abre a gaveta com tudo o que saiu do Meu dia, de você e do agente. Sem item, não existe. */
function BotaoDosIgnorados({ quantos, abrir }: { quantos: number; abrir: () => void }) {
  const texto = textoDosIgnorados(quantos);
  if (texto === null) return null;
  return (
    <div>
      <Button variant="outline" size="sm" onClick={abrir} className="text-muted-foreground">
        <EyeOff aria-hidden />
        {texto}
      </Button>
    </div>
  );
}

/**
 * A rodada pedida aqui, mais o andamento que o SSE mostra, de qualquer rodada. A resposta do POST
 * fecha a rodada dela mesmo se o `terminou` do SSE se perdeu.
 */
function useSincronizacao(rodada: EstadoDaSincronizacao, recarregar: () => void, executor: Executor) {
  const [pedindo, setPedindo] = useState(false);
  const [fechada, setFechada] = useState<string | null>(null);

  const sincronizar = async () => {
    setPedindo(true);
    const resposta = await api.sincronizar();
    setPedindo(false);
    recarregar();
    if (!resposta.ok) {
      executor.avisar({ tom: "erro", texto: resposta.erro.mensagem, detalhe: resposta.erro.acao });
      return;
    }
    setFechada(resposta.dados.id);
    const resumo = resumoDaSincronizacao(resposta.dados);
    executor.avisar(resumo.tom === "feito" ? { tom: "feito", texto: resumo.texto, detalhe: null, linhas: resumo.linhas } : { tom: "erro", texto: resumo.texto, detalhe: "", linhas: resumo.linhas });
  };

  const naTela = rodada.tipo === "rodando" && rodada.id === fechada ? SINCRONIZACAO_PARADA : rodada;
  const rotulo = naTela.tipo === "parada" ? (pedindo ? "Sincronizando" : "Sincronizar agora") : rotuloDaSincronizacao(naTela);
  return { naTela, pedindo, rodando: pedindo || naTela.tipo === "rodando", rotulo, sincronizar: () => void sincronizar() };
}

/** Onde está a conversa de um contato sem cliente, pela lista Qual cliente?: o aviso depois de decidir diz para onde ela vai. */
type OndeDoAlvo = (alvo: AlvoDeVinculo) => OndeEstaADuvida["tipo"] | null;

/** Criar tarefa, ignorar e desfazer, a partir de uma proposta, de um cliente ou de uma conversa. */
function useAcoesDoDia(hoje: Dia | null, recarregar: () => void, executor: Executor, verFazerHoje: () => void, abrir: (gaveta: GavetaDoDia) => void, fila: FilaDeAprovacao, ondeDoAlvo: OndeDoAlvo) {
  const [ocupado, setOcupado] = useState(false);
  // Um id de tarefa por item até dar certo: o clique duplo e a nova tentativa caem na mesma tarefa.
  const rascunhos = useRef(new Map<string, string>());

  const rodar = async (fazer: () => Promise<void>) => {
    setOcupado(true);
    try {
      await fazer();
    } finally {
      setOcupado(false);
      recarregar();
    }
  };

  const desfazer = (alvo: AlvoDoDia, nome: string | null) =>
    void rodar(async () => {
      const desfeito = await api.desfazerIgnorado(alvo);
      if (!desfeito.ok) executor.avisar({ tom: "erro", texto: desfeito.erro.mensagem, detalhe: desfeito.erro.acao });
      else if (nome !== null) executor.avisar({ tom: "feito", texto: `${nome} de volta ao Meu dia.`, detalhe: null });
    });

  const desfazerEscolha = (alvo: AlvoDeVinculo) =>
    void rodar(async () => {
      const desfeito = await api.desfazerEscolha(alvo);
      executor.avisar(desfeito.ok ? { tom: "feito", ...AVISO_DE_DESFEITO } : { tom: "erro", texto: desfeito.erro.mensagem, detalhe: desfeito.erro.acao });
    });

  /** `onde` é onde a conversa estava quando o vendedor a marcou; sem ele (a lista dos não clientes), a frase de sempre. */
  const desfazerNaoCliente = (alvo: AlvoDeVinculo, onde: OndeEstaADuvida["tipo"] | null = null) =>
    void rodar(async () => {
      const desfeito = await api.desfazerEscolha(alvo);
      executor.avisar(desfeito.ok ? { tom: "feito", ...avisoDoNaoClienteDesfeito(onde), noTopo: true } : { tom: "erro", texto: desfeito.erro.mensagem, detalhe: desfeito.erro.acao });
    });

  const acoes: AcoesDoDia = {
    fila,
    ocupado,
    verTarefa: (id) => abrir({ tipo: "tarefa", id }),
    verCompromisso: (id) => abrir({ tipo: "compromisso", id }),
    criarTarefa: (alvo) => {
      const chave = alvo.tipo === "conversa" ? `conversa:${alvo.canal}:${alvo.id}` : `${alvo.tipo}:${alvo.id}`;
      const tarefaId = rascunhos.current.get(chave) ?? crypto.randomUUID();
      rascunhos.current.set(chave, tarefaId);
      void rodar(async () => {
        const resposta = await api.criarDoMeuDia(alvo, tarefaId);
        if (!resposta.ok) {
          executor.avisar({ tom: "erro", texto: resposta.erro.mensagem, detalhe: resposta.erro.acao });
          return;
        }
        rascunhos.current.delete(chave);
        executor.avisar({ tom: "feito", texto: "Tarefa criada em Fazer hoje.", detalhe: resposta.dados.tarefa.titulo });
        verFazerHoje();
      });
    },
    ignorar: (alvo, nome) =>
      void rodar(async () => {
        const resposta = await api.ignorar(alvo);
        if (!resposta.ok) {
          executor.avisar({ tom: "erro", texto: resposta.erro.mensagem, detalhe: resposta.erro.acao });
          return;
        }
        executor.avisar({
          tom: "feito",
          texto: `${nome} saiu da lista e ${textoDaVolta(resposta.dados.ate, hoje ?? resposta.dados.ate)}.`,
          detalhe: "Só volta se ainda estiver pendente.",
          desfazer: () => desfazer(alvo, null),
        });
      }),
    desfazer,
    escolherCliente: (canal, chave) => abrir(canal === "whatsapp" ? { tipo: "conversa", canal, chave } : { tipo: "email", canal, chave }),
    desfazerNaoCliente: (alvo) => desfazerNaoCliente(alvo),
    trocarCliente: desfazerEscolha,
    verConversa: (telefone) => abrir({ tipo: "conversa", canal: "whatsapp", chave: telefone }),
    naoCliente: (alvo) =>
      void rodar(async () => {
        const resposta = await api.escolherCliente(alvo, { naoCliente: true });
        if (!resposta.ok) executor.avisar({ tom: "erro", texto: resposta.erro.mensagem, detalhe: resposta.erro.acao });
        else escolheu(alvo, resposta.dados);
      }),
    verEmail: (id) => abrir({ tipo: "email", canal: "email", chave: id }),
  };

  /** O que dizer depois de a gaveta decidir: os dois avisos levam o Desfazer. O de "não é cliente" fica no topo, por 10 segundos. */
  const escolheu = (alvo: AlvoDeVinculo, resposta: RespostaDaEscolha) => {
    const naoCliente = resposta.estado === "nao_cliente";
    const onde = ondeDoAlvo(alvo);
    executor.avisar({ tom: "feito", ...textoDaEscolha(resposta, onde), desfazer: () => (naoCliente ? desfazerNaoCliente(alvo, onde) : desfazerEscolha(alvo)), ...(naoCliente ? { noTopo: true } : {}) });
    recarregar();
  };

  return { acoes, escolheu };
}

export interface PropsDoMeuDia {
  /** A leitura de `/api/meu-dia` do painel, a mesma que a lateral conta. */
  readonly carga: Carga<DadosDoDia>;
  readonly mudancas: number;
  readonly lista: ListaDoDia | undefined;
  readonly sincronizacao: EstadoDaSincronizacao;
  /** O snapshot do SSE: o CRM barra Aprovar com o motivo, e as contas de e-mail entram no selo da leitura. `null` até o primeiro estado: o servidor responde. */
  readonly estado: EstadoPainel | null;
}

export function MeuDia({ carga, mudancas, lista, sincronizacao, estado }: PropsDoMeuDia) {
  const crm = estado?.conectores.crm.estado ?? null;
  const executor = useExecutor(carga.recarregar);
  const dia = carga.dados;
  const blocos = dia === null ? [] : montarBlocos(dia);
  const ignorados = dia?.todos_os_ignorados ?? [];
  const escolhida = blocoEscolhido(lista === undefined || lista === "ignorados" ? null : lista, blocos);
  const escolher = (id: ListaDoDia) => window.location.replace(hashDaRota({ tela: "meu-dia", lista: id }));
  const sinc = useSincronizacao(sincronizacao, carga.recarregar, executor);
  const selo = dia === null ? null : seloDaLeitura(dia, sinc.naTela, sinc.pedindo);
  // Uma gaveta por vez. O aviso fica acima do véu: o que veio de antes sai ao abrir uma gaveta, para não cobrir os botões dela.
  const [aberta, setAberta] = useState<GavetaDoDia | null>(null);
  const fechar = useCallback(() => setAberta(null), []);
  const abrir = (gaveta: GavetaDoDia) => {
    executor.fecharAviso();
    setAberta(gaveta);
  };
  const fila = useFila({
    executor,
    recarregar: carga.recarregar,
    crm,
    abrir: (id) => abrir({ tipo: "cartao", id }),
    fecharGaveta: (id) => setAberta((atual) => (atual?.tipo === "cartao" && atual.id === id ? null : atual)),
  });
  const verFazerHoje = () => {
    setAberta(null);
    escolher("fazer-hoje");
  };
  const ondeDoAlvo: OndeDoAlvo = (alvo) =>
    dia?.qual_cliente.find((duvida) => {
      const daLinha = alvoDaDuvida(duvida);
      return daLinha?.canal === alvo.canal && daLinha.chave === alvo.chave;
    })?.onde.tipo ?? null;
  const { acoes, escolheu } = useAcoesDoDia(dia?.hoje ?? null, carga.recarregar, executor, verFazerHoje, abrir, fila, ondeDoAlvo);
  // O filtro de canal de cada bloco fica só neste estado: recarregar a página volta a "Tudo".
  const [filtros, setFiltros] = useState<FiltrosPorBloco>({});

  // A escolha vai para o hash: recarregar mantém a lista, e um bloco que esvazia segue escolhido.
  // `#/meu-dia/ignorados` abre a gaveta dos ignorados por cima do bloco, e o hash volta ao bloco.
  useEffect(() => {
    if (dia === null) return;
    if (lista === "ignorados" && ignorados.length > 0) abrir({ tipo: "ignorados" });
    if (lista !== escolhida) escolher(escolhida);
  }, [lista, dia === null, escolhida]);

  // O bloco que perde a fileira esquece a escolha, e ela volta em "Tudo" se a fileira reaparecer.
  useEffect(() => {
    setFiltros((atuais) => limparFiltros(atuais, blocos));
  }, [dia]);

  const selecionado = blocos.find(({ definicao }) => definicao.id === escolhida);
  // Anterior e Próximo andam pelas linhas que a lista mostra, com o filtro de canal aplicado.
  const naLista = selecionado?.conteudo.leitura === "lido" ? itensFiltrados(selecionado.conteudo.itens, filtroAplicado(selecionado.conteudo, filtros[selecionado.definicao.id])) : [];
  const vizinhos = aberta === null ? null : passoNaLista(gavetasDaLista(naLista), (gaveta) => mesmaGaveta(gaveta, aberta));
  const passo: PassoDaLista | null =
    vizinhos === null
      ? null
      : {
          posicao: vizinhos.posicao,
          total: vizinhos.total,
          anterior: vizinhos.anterior === null ? null : () => vizinhos.anterior !== null && abrir(vizinhos.anterior),
          proximo: vizinhos.proximo === null ? null : () => vizinhos.proximo !== null && abrir(vizinhos.proximo),
        };
  const daConversa = aberta?.tipo === "conversa" || aberta?.tipo === "email" ? aberta : null;
  const faseDoWhatsapp = estado?.conectores.whatsapp.estado.fase;
  const foraDoAr = faseDoWhatsapp === undefined || faseDoWhatsapp === "conectado" ? null : faseDoWhatsapp === "atencao" ? "whatsapp_em_atencao" : "whatsapp_desconectado";
  const semLeitura = dia === null ? [] : linhasSemLeitura(dia, escolhida);

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoDaTela
        titulo="Meu dia"
        descricao={dia === null ? "O que pede a sua atenção hoje." : `${diaPorExtenso(dia.hoje)}. O que pede a sua atenção hoje.`}
        acao={dia !== null && selo !== null && <SeloDaLeituraNaTela selo={selo} dia={dia} estado={estado} rotulo={sinc.rotulo} sincronizar={sinc.sincronizar} />}
      />
      {carga.erro && <ErroDeCarga erro={carga.erro} tentar={carga.recarregar} />}
      {dia !== null && (
        <>
          {selecionado !== undefined && (
              <ListaDoBloco
                bloco={selecionado}
                filtro={filtros[selecionado.definicao.id]}
                escolherFiltro={(filtro) => setFiltros((atuais) => ({ ...atuais, [selecionado.definicao.id]: filtro }))}
                dia={dia}
                tudoVazio={diaVazio(blocos)}
                executor={executor}
                acoes={acoes}
                sincronizar={sinc.sincronizar}
                sincronizando={sinc.rodando}
                portao={fila.portao}
                crmFalhou={selo?.crmFalhou ?? false}
              />
          )}
          {semLeitura.map((linha) => (
            <div key={linha.texto} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
              <p className="min-w-0 flex-[1_1_16rem]">{linha.texto}</p>
              {/* Sincronizar fica no selo da leitura, no alto da tela. */}
              {linha.botao === "conexoes" && <BotaoDoMotivo botao="conexoes" sincronizar={sinc.sincronizar} sincronizando={sinc.rodando} />}
            </div>
          ))}
          <NaoClientes itens={dia.nao_clientes} acoes={acoes} />
          <BotaoDosIgnorados quantos={ignorados.length} abrir={() => abrir({ tipo: "ignorados" })} />
        </>
      )}
      <GavetasDasConversas
        gaveta={daConversa}
        // As linhas dos blocos antes das de Qual cliente?: a conversa que está nos dois abre a gaveta do bloco, com Ignorar.
        conversas={[...(dia?.responder.itens ?? []), ...(dia?.esperando_cliente.itens ?? []), ...(dia?.qual_cliente ?? [])]}
        fechar={fechar}
        escolheu={escolheu}
        passo={passo}
        acoes={(conversa) => acoesDaConversaNaGaveta(conversa, acoes)}
        foraDoAr={foraDoAr}
        fila={{ naFila: new Set(dia?.aprovar.map((escrita) => escrita.id)), verCartao: fila.ver }}
      />
      <GavetaDoCartao id={aberta?.tipo === "cartao" ? aberta.id : null} mudancas={mudancas} fila={fila} fechar={fechar} passo={passo} />
      <GavetaDaTarefa id={aberta?.tipo === "tarefa" ? aberta.id : null} mudancas={mudancas} executor={executor} passo={passo} fechar={fechar} />
      {dia !== null && <GavetaDosIgnorados aberta={aberta?.tipo === "ignorados"} itens={ignorados} hoje={dia.hoje} ocupado={acoes.ocupado} trazerDeVolta={acoes.desfazer} fechar={fechar} />}
      <GavetaDoCompromisso id={aberta?.tipo === "compromisso" ? aberta.id : null} agenda={dia?.compromissos_de_hoje.itens ?? []} passo={passo} fechar={fechar} />
      <AvisoFlutuante aviso={executor.aviso} fechar={executor.fecharAviso} />
    </div>
  );
}
