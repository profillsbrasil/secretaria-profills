import { LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ErroOperacao, ItemDeEsperando, ItemDeResponder, MensagemParaLer } from "../../dominio";
import { chaveDoItem } from "../../dominio";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { AlertaDeErro, Selo } from "../cartoes/Cartao";
import {
  NOMES_DOS_SINAIS,
  avisoDasMarcas,
  avisoDosIlegiveis,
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
  tituloDaConversa,
  type AlvoDeVinculo,
  type Escolha,
  type RespostaDaEscolha,
} from "../conversas";
import type { GavetaDaConversa } from "../gaveta";
import { MOTIVOS_DO_WHATSAPP } from "../meu-dia";
import { momento } from "../tempo";
import { BotaoDoMotivo, api } from "./comum";
import { CabecalhoDaGaveta, CorpoDaGaveta, Gaveta, RodapeDaGaveta, type PassoDaLista } from "./Gaveta";
import { LerEmail } from "./LerEmail";
import { TextoDaMensagem } from "./TextoMarcado";

/** A gaveta aberta numa conversa: escolher o cliente, ler a conversa do WhatsApp ou ler o e-mail. */
export type GavetaAberta = GavetaDaConversa | null;

type Ambigua = Extract<ItemDeResponder | ItemDeEsperando, { readonly vinculo: "ambiguo" }>;

/** A conversa de e-mail sem cliente só chega à gaveta com endereço: sem ele, a linha nem tem o botão. */
function alvoDaAmbigua(item: Ambigua): AlvoDeVinculo | null {
  if (item.canal === "whatsapp") return { canal: "whatsapp", chave: item.telefone };
  return item.endereco === null ? null : { canal: "email", chave: item.endereco };
}

export function EscolherCliente({ item, fechar, escolheu }: { item: Ambigua; fechar: () => void; escolheu: (alvo: AlvoDeVinculo, resposta: RespostaDaEscolha) => void }) {
  const grupo = useId();
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<ErroOperacao | null>(null);
  // O clique duplo chega antes do render que desabilita o botão.
  const enviando = useRef(false);
  const alvo = alvoDaAmbigua(item);

  const enviar = async (escolha: Escolha) => {
    if (enviando.current || alvo === null) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    const resposta = await api.escolherCliente(alvo, escolha);
    enviando.current = false;
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.erro);
    escolheu(alvo, resposta.dados);
    fechar();
  };

  const doEmail = item.canal === "email";
  const titulo = item.canal === "whatsapp" ? formatarTelefone(item.telefone) : (item.endereco ?? "E-mail sem endereço");
  const motivo = item.canal === "whatsapp" ? motivoDaDuvida(item) : motivoDaDuvidaDoEmail(item);
  const nomeDoContato = item.canal === "whatsapp" ? nomeNoWhatsapp(item.nome_no_whatsapp) : nomeDoRemetente(item.nome_do_remetente);
  return (
    <>
      <CabecalhoDaGaveta titulo={titulo} />
      <CorpoDaGaveta>
        <p className="leading-snug break-words">
          <span>{motivo}</span>
          {nomeDoContato !== null && <span className="text-muted-foreground"> {nomeDoContato}</span>}
        </p>
        <fieldset className="flex flex-col gap-2" disabled={ocupado}>
          <legend className="sr-only">{doEmail ? "Clientes do CRM com este endereço" : "Clientes do CRM com este número"}</legend>
          {item.candidatos.map((candidato) => {
            const lugar = lugarDoCandidato(candidato);
            const marcado = selecionado === candidato.id;
            return (
              <label
                key={candidato.id}
                className={cn(
                  "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors hover:bg-accent has-focus-visible:bg-accent",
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
      </CorpoDaGaveta>
      <RodapeDaGaveta
        esquerda={
          <Button variant="outline" disabled={ocupado} onClick={() => void enviar({ naoCliente: true })}>
            Não é cliente
          </Button>
        }
      >
        <Button disabled={ocupado || selecionado === null} onClick={() => selecionado !== null && void enviar({ clienteId: selecionado })}>
          {ocupado && <LoaderCircle aria-hidden className="animate-spin" />}
          Confirmar
        </Button>
      </RodapeDaGaveta>
    </>
  );
}

/** A conversa aberta: lendo, lida (com as em quarentena que a leitura não trouxe, abertas uma a uma) ou com erro. */
export type LeituraDaConversa =
  | { readonly tipo: "lendo" }
  | { readonly tipo: "lida"; readonly mensagens: readonly MensagemParaLer[]; readonly ilegiveis: number; readonly retidasComErro: readonly ErroOperacao[] }
  | { readonly tipo: "erro"; readonly erro: ErroOperacao };

/**
 * Lê as últimas mensagens pela rota do painel e abre as em quarentena que ficaram antes delas. O texto
 * fica só neste estado e some quando a gaveta fecha: nada vai ao banco, ao armazenamento do navegador nem ao hash.
 */
function useConversa(conversa: string, retidas: readonly string[], tentativa: number): LeituraDaConversa {
  const [leitura, setLeitura] = useState<LeituraDaConversa>({ tipo: "lendo" });
  const chave = retidas.join(",");

  useEffect(() => {
    let valendo = true;
    setLeitura({ tipo: "lendo" });
    void (async () => {
      const lida = await api.verConversa(conversa);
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

/** O WhatsApp fora de `conectado`: a conversa que não abre diz isso e manda a Conexões, no lugar do erro da leitura. */
export type WhatsappForaDoAr = "whatsapp_desconectado" | "whatsapp_em_atencao" | null;

type ItemDaGavetaDoWhatsapp = Extract<ItemDeResponder | ItemDeEsperando, { readonly canal: "whatsapp" }>;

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
}: {
  item: ItemDaGavetaDoWhatsapp;
  leitura: LeituraDaConversa;
  foraDoAr: WhatsappForaDoAr;
  tentarDeNovo: () => void;
  passo?: PassoDaLista | null;
  acoes: AcoesDaGavetaDaConversa;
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
  const motivo = foraDoAr === null ? null : MOTIVOS_DO_WHATSAPP[foraDoAr];
  return (
    <>
      <CabecalhoDaGaveta titulo={tituloDaConversa(item)} apoio="Conversa do WhatsApp" passo={passo} />
      <CorpoDaGaveta>
        {leitura.tipo === "lendo" && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            Abrindo a conversa.
          </p>
        )}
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
              <p className="text-sm text-muted-foreground">O WhatsApp não tem mensagens desta conversa nesta máquina.</p>
            ) : (
              <ol aria-label="Últimas mensagens" className="flex flex-col gap-4">
                {leitura.mensagens.map((mensagem) => (
                  <MensagemDaConversa key={mensagem.id} mensagem={mensagem} quem={quem} agora={agora} />
                ))}
              </ol>
            )}
            {leitura.ilegiveis > 0 && <p className="text-sm leading-snug text-muted-foreground">{avisoDosIlegiveis(leitura.ilegiveis)}</p>}
          </>
        )}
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
        {acoes.direita}
      </RodapeDaGaveta>
    </>
  );
}

/** A gaveta "Ver conversa": as últimas mensagens, lidas na hora. O vendedor lê, e nada libera o texto ao agente. */
function LerConversa({ item, foraDoAr, passo, acoes }: { item: ItemDaGavetaDoWhatsapp; foraDoAr: WhatsappForaDoAr; passo: PassoDaLista | null; acoes: AcoesDaGavetaDaConversa }) {
  const [tentativa, setTentativa] = useState(0);
  const leitura = useConversa(item.conversa, "mensagens_em_quarentena" in item ? item.mensagens_em_quarentena : [], tentativa);
  return <ConteudoDaConversa item={item} leitura={leitura} foraDoAr={foraDoAr} tentarDeNovo={() => setTentativa((n) => n + 1)} passo={passo} acoes={acoes} />;
}

type ItemDaGaveta = ItemDeResponder | ItemDeEsperando;

/** O rodapé de quem lê uma conversa: o que a tira do Meu dia, no canto esquerdo, e a principal, à direita. */
export interface AcoesDaGavetaDaConversa {
  readonly esquerda: ReactNode;
  readonly direita: ReactNode;
}

/** O que a gaveta pedida mostra, ou `null` quando o item não tem mais o que ela pede. */
function conteudoPedido(gaveta: NonNullable<GavetaAberta>, item: ItemDaGaveta): Mostrada | null {
  if (gaveta.tipo === "escolher") return "vinculo" in item && item.vinculo === "ambiguo" ? { tipo: "escolher", item } : null;
  if (gaveta.tipo === "conversa") return item.canal === "whatsapp" ? { tipo: "conversa", item } : null;
  return item.canal === "email" ? { tipo: "email", item } : null;
}

type Mostrada =
  | { readonly tipo: "escolher"; readonly item: Ambigua }
  | { readonly tipo: "conversa"; readonly item: ItemDaGavetaDoWhatsapp }
  | { readonly tipo: "email"; readonly item: Extract<ItemDaGaveta, { readonly canal: "email" }> };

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
}) {
  const { gaveta, fechar, passo } = props;
  const item = gaveta === null ? undefined : props.conversas.find((conversa) => conversa.canal === gaveta.canal && chaveDoItem(conversa) === gaveta.chave);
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
      {atual?.tipo === "escolher" && <EscolherCliente key={`${atual.item.canal}:${chaveDoItem(atual.item)}`} item={atual.item} fechar={fechar} escolheu={props.escolheu} />}
      {atual?.tipo === "conversa" && <LerConversa key={atual.item.telefone} item={atual.item} foraDoAr={props.foraDoAr} passo={passoDaVez} acoes={props.acoes(atual.item)} />}
      {atual?.tipo === "email" && <LerEmail key={atual.item.id} item={atual.item} passo={passoDaVez} acoes={props.acoes(atual.item)} />}
    </Gaveta>
  );
}
