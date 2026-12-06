import { LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { DuvidaDeCliente, DuvidaDeEmail, DuvidaDoWhatsapp, ErroOperacao, ItemDeEsperando, ItemDeResponder, MensagemParaLer, Trecho } from "../../dominio";
import { chaveDoItem } from "../../dominio";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { AlertaDeErro, Selo } from "../cartoes/Cartao";
import {
  NOMES_DOS_SINAIS,
  avisoDasMarcas,
  avisoDosIlegiveis,
  chaveDaDuvida,
  CONVERSA_VAZIA,
  formatarTelefone,
  lugarDoCandidato,
  maisAntigaPrimeiro,
  mensagemSemTexto,
  motivoDaDuvida,
  motivoDaDuvidaDoEmail,
  nomeDaMidia,
  nomeDoRemetente,
  nomeNoWhatsapp,
  partesDoTexto,
  retidaNaConversa,
  retidasQueFaltam,
  textoSemConversaGuardada,
  tituloDaConversa,
  tituloDoEmail,
  type AlvoDeVinculo,
  type RespostaDaEscolha,
} from "../conversas";
import type { GavetaDaConversa } from "../gaveta";
import { MOTIVOS_DO_WHATSAPP } from "../meu-dia";
import { FRASES_DO_TRECHO, faixaDaRevisao, fraseDaOrigem, trechoNaLeitura } from "../revisao";
import { momento } from "../tempo";
import { BotaoDoMotivo, SelosDaConversa, api } from "./comum";
import { BotaoFechar, CabecalhoDaGaveta, CorpoDaGaveta, Gaveta, ROTULO_DE_SECAO, RodapeDaGaveta, type PassoDaLista } from "./Gaveta";
import { LerEmail } from "./LerEmail";
import { TextoDaMensagem } from "./TextoMarcado";

/** A gaveta aberta numa conversa: ler a conversa do WhatsApp ou ler o e-mail. */
export type GavetaAberta = GavetaDaConversa | null;

/** Uma linha de Responder ou de Esperando cliente, ou um contato de Qual cliente? que não está nesses blocos. */
type ItemDaGaveta = ItemDeResponder | ItemDeEsperando | DuvidaDeCliente;

type Ambigua = Extract<ItemDaGaveta, { readonly vinculo: "ambiguo" }>;

/** A conversa de e-mail sem cliente só chega à gaveta com endereço: sem ele, a linha nem tem o botão. */
function alvoDaAmbigua(item: Ambigua): AlvoDeVinculo | null {
  if (item.canal === "whatsapp") return { canal: "whatsapp", chave: item.telefone };
  return item.endereco === null ? null : { canal: "email", chave: item.endereco };
}

/** A escolha do cliente dentro da gaveta que lê a conversa: a seção embaixo das mensagens e o Confirmar do rodapé. */
export interface EscolhaNaGaveta {
  readonly secao: ReactNode;
  readonly confirmar: ReactNode;
}

/**
 * A conversa sem cliente se decide na própria gaveta que a lê: o vendedor vê o que foi dito enquanto
 * escolhe. `null` na conversa que já tem cliente. Confirmar grava a escolha e fecha a gaveta; Não é
 * cliente fica no rodapé, com as ações da conversa.
 */
export function useEscolhaDoCliente(item: ItemDaGaveta, escolheu: (alvo: AlvoDeVinculo, resposta: RespostaDaEscolha) => void, fechar: () => void): EscolhaNaGaveta | null {
  const grupo = useId();
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<ErroOperacao | null>(null);
  // O clique duplo chega antes do render que desabilita o botão.
  const enviando = useRef(false);
  if (!("vinculo" in item) || item.vinculo !== "ambiguo") return null;
  const alvo = alvoDaAmbigua(item);
  if (alvo === null) return null;

  const enviar = async (clienteId: number) => {
    if (enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    const resposta = await api.escolherCliente(alvo, { clienteId });
    enviando.current = false;
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.erro);
    escolheu(alvo, resposta.dados);
    fechar();
  };

  const motivo = item.canal === "whatsapp" ? motivoDaDuvida(item) : motivoDaDuvidaDoEmail(item);
  const nomeDoContato = item.canal === "whatsapp" ? nomeNoWhatsapp(item.nome_no_whatsapp) : nomeDoRemetente(item.nome_do_remetente);
  return {
    secao: (
      <section className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-2" disabled={ocupado}>
          <legend className={cn(ROTULO_DE_SECAO, "mb-2")}>Qual cliente é este?</legend>
          <p className="mb-1 leading-snug break-words">
            <span>{motivo}</span>
            {nomeDoContato !== null && <span className="text-muted-foreground"> {nomeDoContato}</span>}
          </p>
          {item.candidatos.map((candidato) => {
            const lugar = lugarDoCandidato(candidato);
            const marcado = selecionado === candidato.id;
            return (
              <label
                key={candidato.id}
                className={cn(
                  // `relative` prende o rádio escondido (`sr-only`, absoluto) ao cartão: sem isso, o foco nele rolava a gaveta e o cabeçalho sumia.
                  "relative flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors hover:bg-accent has-focus-visible:bg-accent",
                  marcado ? "border-primary" : "border-border",
                )}
              >
                <input type="radio" name={grupo} value={candidato.id} checked={marcado} onChange={() => setSelecionado(candidato.id)} className="sr-only" />
                <span aria-hidden className={cn("size-3.5 shrink-0 rounded-full border-[1.5px]", marcado ? "border-primary bg-[radial-gradient(var(--primary)_45%,transparent_50%)]" : "border-input")} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-base font-medium" title={candidato.nome}>
                    {candidato.nome}
                  </span>
                  {lugar !== null && <span className="truncate text-sm text-muted-foreground">{lugar}</span>}
                </span>
              </label>
            );
          })}
        </fieldset>
        {erro && <AlertaDeErro erro={erro} />}
      </section>
    ),
    confirmar: (
      <Button disabled={ocupado || selecionado === null} onClick={() => selecionado !== null && void enviar(selecionado)}>
        {ocupado && <LoaderCircle aria-hidden className="animate-spin" />}
        Confirmar cliente
      </Button>
    ),
  };
}

/** A conversa aberta: lendo, lida (com as em quarentena que a leitura não trouxe, abertas uma a uma) ou com erro. */
export type LeituraDaConversa =
  | { readonly tipo: "lendo" }
  | { readonly tipo: "lida"; readonly mensagens: readonly MensagemParaLer[]; readonly ilegiveis: number; readonly retidasComErro: readonly ErroOperacao[] }
  | { readonly tipo: "erro"; readonly erro: ErroOperacao };

/**
 * Lê pela rota do painel as últimas mensagens e abre as em quarentena que ficaram antes delas; com `trecho`,
 * lê as mensagens do trecho de um cartão, da primeira à última, as em quarentena junto. O texto fica só
 * neste estado e some quando a gaveta fecha: nada vai ao banco, ao armazenamento do navegador nem ao hash.
 */
function useConversa(conversa: string, retidas: readonly string[], tentativa: number, trecho: Trecho | null = null): LeituraDaConversa {
  const [leitura, setLeitura] = useState<LeituraDaConversa>({ tipo: "lendo" });
  const chave = [...retidas, trecho?.primeira.em, trecho?.ultima.em].join(",");

  useEffect(() => {
    let valendo = true;
    setLeitura({ tipo: "lendo" });
    void (async () => {
      const lida = await (trecho === null ? api.verConversa(conversa) : api.verTrecho(trecho));
      if (!lida.ok) {
        if (valendo) setLeitura({ tipo: "erro", erro: lida.erro });
        return;
      }
      const abertas = await Promise.all(retidasQueFaltam(lida.dados.mensagens, retidas).map((id) => api.mensagemEmQuarentena(conversa, id)));
      if (!valendo) return;
      const antes = abertas.flatMap((aberta) => (aberta.ok ? [retidaNaConversa(aberta.dados)] : []));
      const retidasComErro = abertas.flatMap((aberta) => (aberta.ok ? [] : [aberta.erro]));
      setLeitura({ tipo: "lida", mensagens: maisAntigaPrimeiro([...antes, ...lida.dados.mensagens]), ilegiveis: lida.dados.ilegiveis, retidasComErro });
    })();
    return () => {
      valendo = false;
    };
  }, [conversa, chave, tentativa]);

  return leitura;
}

/**
 * Uma mensagem da conversa: a do cliente à esquerda, a do vendedor à direita com "Você", cada uma com o
 * dia e a hora. A mensagem sem texto diz o motivo; a em quarentena traz o aviso e os sinais acima do texto.
 */
export function MensagemDaConversa({ mensagem, quem, agora }: { mensagem: MensagemParaLer; quem: string; agora: Date }) {
  const midia = mensagem.texto === null ? null : nomeDaMidia(mensagem.midia);
  const aviso = mensagem.texto === null ? null : avisoDasMarcas(partesDoTexto(mensagem.texto));
  return (
    <li className={cn("flex max-w-[85%] flex-col gap-1.5", mensagem.daConta ? "items-end self-end" : "items-start self-start")}>
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{mensagem.daConta ? "Você" : quem}</span> · {momento(mensagem.em, agora)}
      </p>
      {mensagem.sinais.length > 0 && (
        <>
          <p className="text-sm leading-snug text-muted-foreground">A Secretária escondeu este texto do agente. Você pode ler. Ele não.</p>
          <div className="flex flex-wrap gap-1.5">
            {mensagem.sinais.map((sinal) => (
              <Selo key={sinal} tom="atencao" texto={NOMES_DOS_SINAIS[sinal]} />
            ))}
          </div>
        </>
      )}
      {midia !== null && <p className="text-sm font-medium text-muted-foreground">{midia}</p>}
      {mensagem.texto !== null ? (
        <TextoDaMensagem texto={mensagem.texto} className={cn(mensagem.daConta && "bg-accent")} />
      ) : (
        <p className={cn("rounded-lg border px-3 py-2 text-sm text-muted-foreground", mensagem.daConta ? "bg-accent" : "bg-sidebar")}>{mensagemSemTexto(mensagem)}</p>
      )}
      {aviso !== null && <p className="text-sm leading-snug text-muted-foreground">{aviso}</p>}
    </li>
  );
}

function AbrindoAConversa() {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      Abrindo a conversa.
    </p>
  );
}

function ListaDeMensagens({ rotulo, mensagens, quem, agora }: { rotulo: string; mensagens: readonly MensagemParaLer[]; quem: string; agora: Date }) {
  return (
    <ol aria-label={rotulo} className="flex flex-col gap-4">
      {mensagens.map((mensagem) => (
        <MensagemDaConversa key={mensagem.id} mensagem={mensagem} quem={quem} agora={agora} />
      ))}
    </ol>
  );
}

/** O que a faixa da revisão precisa do Meu dia: os cartões que esperam na fila e como abrir um deles. */
export interface FilaNaConversa {
  readonly naFila: ReadonlySet<string>;
  verCartao(id: string): void;
}

/**
 * No alto da conversa, até onde o agente revisou e o que saiu disso; com o cartão na fila, Ver o texto o abre.
 * A gaveta abre rolada até a mensagem mais nova: a faixa fica presa no alto do corpo, e as mensagens passam embaixo dela.
 * O `-top-5` desconta o respiro de cima do corpo, que o `sticky` respeita: sem ele, a mensagem aparece acima da faixa.
 */
function FaixaDaRevisao({ item, fila, agora }: { item: ItemDaGavetaDoWhatsapp; fila: FilaNaConversa; agora: Date }) {
  // O contato de Qual cliente? fora dos blocos não traz a revisão: o agente não revisa conversa sem cliente.
  const faixa = faixaDaRevisao("revisao" in item ? item.revisao : null, fila.naFila, agora);
  if (faixa === null) return null;
  const { cartao } = faixa;
  return (
    <div className="sticky -top-5 z-10 -mx-5 -mt-5 bg-card px-5 pt-5 pb-1 sm:-mx-6 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted px-3 py-2.5">
        <p className="min-w-0 flex-[1_1_14rem] text-sm leading-snug">{faixa.texto}</p>
        {cartao !== null && (
          <Button variant="outline" onClick={() => fila.verCartao(cartao)}>
            Ver o texto
          </Button>
        )}
      </div>
    </div>
  );
}

/** O WhatsApp fora de `conectado`: a conversa que não abre diz isso e manda a Conexões, no lugar do erro da leitura. */
export type WhatsappForaDoAr = "whatsapp_desconectado" | "whatsapp_em_atencao" | null;

type ItemDaGavetaDoWhatsapp = Extract<ItemDeResponder | ItemDeEsperando, { readonly canal: "whatsapp" }> | Extract<DuvidaDoWhatsapp, { readonly conversa: string }>;

/**
 * O que a gaveta da conversa mostra com a leitura na mão. "A Secretária só lê" fecha o corpo, e o rodapé
 * leva as ações da linha; com erro, "Tentar de novo" lê outra vez.
 */
export function ConteudoDaConversa({
  item,
  leitura,
  foraDoAr,
  tentarDeNovo,
  passo = null,
  acoes,
  fila,
  escolha = null,
}: {
  item: ItemDaGavetaDoWhatsapp;
  leitura: LeituraDaConversa;
  foraDoAr: WhatsappForaDoAr;
  tentarDeNovo: () => void;
  passo?: PassoDaLista | null;
  acoes: AcoesDaGavetaDaConversa;
  fila: FilaNaConversa;
  /** A escolha do cliente, na conversa sem cliente: a seção vai embaixo das mensagens, e Confirmar toma o lugar da principal. */
  escolha?: EscolhaNaGaveta | null;
}) {
  const agora = new Date();
  const fim = useRef<HTMLParagraphElement>(null);
  const lida = leitura.tipo === "lida";
  // As mensagens novas ficam no fim: a gaveta abre mostrando a mais recente. Rola só o corpo dela, que é o pai
  // da frase do fim; o `scrollIntoView` rolaria também a página atrás do véu.
  useEffect(() => {
    const corpo = fim.current?.parentElement;
    if (lida && corpo) corpo.scrollTop = corpo.scrollHeight;
  }, [lida]);
  const quem = item.cliente?.nome ?? formatarTelefone(item.telefone);
  const ambiguo = item.vinculo === "ambiguo";
  // Em Esperando cliente a conversa não tem quarentena: a última mensagem é do vendedor.
  const emQuarentena = "em_quarentena" in item && item.em_quarentena;
  const motivo = foraDoAr === null ? null : MOTIVOS_DO_WHATSAPP[foraDoAr];
  return (
    <>
      <CabecalhoDaGaveta titulo={tituloDaConversa(item)} apoio="Conversa do WhatsApp" passo={passo}>
        {(ambiguo || emQuarentena) && <SelosDaConversa ambiguo={ambiguo} emQuarentena={emQuarentena} />}
      </CabecalhoDaGaveta>
      <CorpoDaGaveta>
        <FaixaDaRevisao item={item} fila={fila} agora={agora} />
        {leitura.tipo === "lendo" && <AbrindoAConversa />}
        {leitura.tipo === "erro" && (
          <div className="flex flex-col items-start gap-3">
            <AlertaDeErro erro={motivo === null ? leitura.erro : { ...leitura.erro, mensagem: motivo.texto, acao: motivo.acao }} />
            {motivo !== null && <BotaoDoMotivo botao={motivo.botao} sincronizar={tentarDeNovo} sincronizando={false} />}
          </div>
        )}
        {leitura.tipo === "lida" && (
          <>
            {leitura.retidasComErro.map((erro, indice) => (
              <AlertaDeErro key={indice} erro={erro} />
            ))}
            {leitura.mensagens.length === 0 ? (
              <p className="text-sm text-muted-foreground">{CONVERSA_VAZIA}</p>
            ) : (
              <ListaDeMensagens rotulo="Últimas mensagens" mensagens={leitura.mensagens} quem={quem} agora={agora} />
            )}
            {leitura.ilegiveis > 0 && <p className="text-sm leading-snug text-muted-foreground">{avisoDosIlegiveis(leitura.ilegiveis)}</p>}
          </>
        )}
        {escolha?.secao}
        <p ref={fim} className="text-sm leading-snug text-muted-foreground">
          A Secretária só lê. Para responder, abra o WhatsApp.
        </p>
      </CorpoDaGaveta>
      <RodapeDaGaveta esquerda={acoes.esquerda}>
        {leitura.tipo === "erro" && (
          <Button variant="outline" onClick={tentarDeNovo}>
            Tentar de novo
          </Button>
        )}
        {escolha === null ? acoes.direita : escolha.confirmar}
      </RodapeDaGaveta>
    </>
  );
}

/** A gaveta "Ver conversa": as últimas mensagens, lidas na hora. O vendedor lê, e nada libera o texto ao agente. */
function LerConversa({ item, foraDoAr, passo, acoes, fila, escolheu, fechar }: { item: ItemDaGavetaDoWhatsapp; foraDoAr: WhatsappForaDoAr; passo: PassoDaLista | null; acoes: AcoesDaGavetaDaConversa; fila: FilaNaConversa } & Escolheu) {
  const [tentativa, setTentativa] = useState(0);
  const leitura = useConversa(item.conversa, "mensagens_em_quarentena" in item ? item.mensagens_em_quarentena : [], tentativa);
  const escolha = useEscolhaDoCliente(item, escolheu, fechar);
  return <ConteudoDaConversa item={item} leitura={leitura} foraDoAr={foraDoAr} tentarDeNovo={() => setTentativa((n) => n + 1)} passo={passo} acoes={acoes} fila={fila} escolha={escolha} />;
}

/**
 * O trecho de onde saiu o texto de um cartão, lido na hora pelo JID: as mensagens dele, as em quarentena junto,
 * como na gaveta Ver conversa. Abre dentro da gaveta do cartão, no lugar dele; Voltar ao cartão volta ao mesmo cartão.
 */
export function ConteudoDoTrecho({ origem, quem, leitura, tentarDeNovo, passo, voltar }: { origem: Trecho; quem: string; leitura: LeituraDaConversa; tentarDeNovo: () => void; passo: PassoDaLista | null; voltar: () => void }) {
  const agora = new Date();
  const lida = leitura.tipo === "lida" ? leitura : null;
  const frase = lida === null ? null : FRASES_DO_TRECHO[trechoNaLeitura(lida)];
  return (
    <>
      <CabecalhoDaGaveta titulo={quem} apoio={fraseDaOrigem(origem)} passo={passo} />
      <CorpoDaGaveta>
        {leitura.tipo === "lendo" && <AbrindoAConversa />}
        {leitura.tipo === "erro" && <AlertaDeErro erro={leitura.erro} />}
        {lida !== null && lida.mensagens.length > 0 && (
          <>
            <p className="text-sm leading-snug text-muted-foreground">As mensagens que o agente leu para redigir o cartão.</p>
            <ListaDeMensagens rotulo="Mensagens do trecho" mensagens={lida.mensagens} quem={quem} agora={agora} />
          </>
        )}
        {lida !== null && lida.ilegiveis > 0 && <p className="text-sm leading-snug text-muted-foreground">{avisoDosIlegiveis(lida.ilegiveis)}</p>}
        {frase !== null && <p className="text-sm leading-snug text-muted-foreground">{frase}</p>}
      </CorpoDaGaveta>
      <RodapeDaGaveta
        esquerda={
          <Button variant="outline" onClick={voltar}>
            Voltar ao cartão
          </Button>
        }
      >
        {leitura.tipo === "erro" && (
          <Button variant="outline" onClick={tentarDeNovo}>
            Tentar de novo
          </Button>
        )}
        <BotaoFechar />
      </RodapeDaGaveta>
    </>
  );
}

/** A leitura do trecho de um cartão, pela primeira e a última mensagem. O texto fica só neste estado, como na gaveta Ver conversa. */
export function TrechoDoCartao(props: { origem: Trecho; quem: string; passo: PassoDaLista | null; voltar: () => void }) {
  const [tentativa, setTentativa] = useState(0);
  const leitura = useConversa(props.origem.conversa, [], tentativa, props.origem);
  return <ConteudoDoTrecho {...props} leitura={leitura} tentarDeNovo={() => setTentativa((n) => n + 1)} />;
}

/** Quem a gaveta avisa depois de o vendedor escolher o cliente, e como ela fecha. */
export interface Escolheu {
  readonly escolheu: (alvo: AlvoDeVinculo, resposta: RespostaDaEscolha) => void;
  readonly fechar: () => void;
}

/** O rodapé de quem lê uma conversa: o que a tira do Meu dia, no canto esquerdo, e a principal, à direita. */
export interface AcoesDaGavetaDaConversa {
  readonly esquerda: ReactNode;
  readonly direita: ReactNode;
}

/** O que a gaveta pedida mostra, ou `null` quando o item não tem mais o que ela pede. O contato sem conversa guardada só tem a escolha. */
function conteudoPedido(gaveta: NonNullable<GavetaAberta>, item: ItemDaGaveta): Mostrada | null {
  if (gaveta.tipo === "conversa") {
    if (item.canal !== "whatsapp") return null;
    return item.conversa === null ? { tipo: "sem_conversa", item } : { tipo: "conversa", item };
  }
  if (item.canal !== "email") return null;
  return item.id === null ? { tipo: "sem_conversa", item } : { tipo: "email", item };
}

type Mostrada =
  | { readonly tipo: "conversa"; readonly item: ItemDaGavetaDoWhatsapp }
  | { readonly tipo: "email"; readonly item: Exclude<Extract<ItemDaGaveta, { readonly canal: "email" }>, { readonly id: null }> }
  | { readonly tipo: "sem_conversa"; readonly item: Extract<DuvidaDoWhatsapp, { readonly conversa: null }> | Extract<DuvidaDeEmail, { readonly id: null }> };

/** A chave do item no canal, como a gaveta a pede: a da linha do bloco, ou a do contato de Qual cliente?. */
const chaveNaGaveta = (item: ItemDaGaveta) => ("onde" in item ? chaveDaDuvida(item) : chaveDoItem(item));

/**
 * O contato de Qual cliente? cuja conversa a Secretária não guardou: a gaveta diz por quê e manda ao celular ou ao
 * programa de e-mail, e a escolha fica embaixo, como na conversa lida.
 */
export function SemConversaGuardada({ item, passo, acoes, escolheu, fechar }: { item: Extract<Mostrada, { readonly tipo: "sem_conversa" }>["item"]; passo: PassoDaLista | null; acoes: AcoesDaGavetaDaConversa } & Escolheu) {
  const escolha = useEscolhaDoCliente(item, escolheu, fechar);
  const doEmail = item.canal === "email";
  return (
    <>
      <CabecalhoDaGaveta titulo={doEmail ? tituloDoEmail(item) : tituloDaConversa(item)} apoio={doEmail ? "E-mail" : "Conversa do WhatsApp"} passo={passo}>
        <SelosDaConversa ambiguo emQuarentena={false} />
      </CabecalhoDaGaveta>
      <CorpoDaGaveta>
        <p className="text-sm leading-snug text-muted-foreground">{textoSemConversaGuardada(item)}</p>
        {escolha?.secao}
        <p className="text-sm leading-snug text-muted-foreground">A Secretária só lê. Para responder, abra o {doEmail ? "e-mail" : "WhatsApp"}.</p>
      </CorpoDaGaveta>
      <RodapeDaGaveta esquerda={acoes.esquerda}>{escolha?.confirmar ?? acoes.direita}</RodapeDaGaveta>
    </>
  );
}

/**
 * As gavetas das conversas. Ficam abertas enquanto o item segue num bloco do jeito que a gaveta pede.
 * `conversas` traz os itens de Responder e de Esperando cliente, e o item se acha pelo canal e pela chave.
 * `acoes` desenha, no rodapé de quem lê, as ações da conversa, as mesmas da linha.
 */
export function GavetasDasConversas(props: {
  gaveta: GavetaAberta;
  conversas: readonly ItemDaGaveta[];
  fechar: () => void;
  escolheu: (alvo: AlvoDeVinculo, resposta: RespostaDaEscolha) => void;
  passo: PassoDaLista | null;
  acoes: (item: ItemDaGaveta) => AcoesDaGavetaDaConversa;
  foraDoAr: WhatsappForaDoAr;
  fila: FilaNaConversa;
}) {
  const { gaveta, fechar, passo } = props;
  const item = gaveta === null ? undefined : props.conversas.find((conversa) => conversa.canal === gaveta.canal && chaveNaGaveta(conversa) === gaveta.chave);
  const pedido = gaveta !== null && item !== undefined ? conteudoPedido(gaveta, item) : null;
  const pedida = pedido !== null;
  const mostrada = useRef<Mostrada | null>(null);
  if (pedido !== null) mostrada.current = pedido;
  const atual = mostrada.current;

  // O item que sai do Meu dia (escolhido, ignorado, respondido, conta desconectada) leva a gaveta junto, e ela não reabre sozinha.
  useEffect(() => {
    if (gaveta !== null && !pedida) fechar();
  }, [gaveta, pedida, fechar]);

  const passoDaVez = pedida ? passo : null;

  return (
    <Gaveta aberta={pedida} fechar={fechar} fechou={() => (mostrada.current = null)}>
      {atual?.tipo === "conversa" && (
        <LerConversa key={atual.item.telefone} item={atual.item} foraDoAr={props.foraDoAr} passo={passoDaVez} acoes={props.acoes(atual.item)} fila={props.fila} escolheu={props.escolheu} fechar={fechar} />
      )}
      {atual?.tipo === "email" && <LerEmail key={atual.item.id} item={atual.item} passo={passoDaVez} acoes={props.acoes(atual.item)} escolheu={props.escolheu} fechar={fechar} />}
      {atual?.tipo === "sem_conversa" && (
        <SemConversaGuardada key={chaveNaGaveta(atual.item)} item={atual.item} passo={passoDaVez} acoes={props.acoes(atual.item)} escolheu={props.escolheu} fechar={fechar} />
      )}
    </Gaveta>
  );
}
