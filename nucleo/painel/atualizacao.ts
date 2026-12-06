import type { Bloqueio, EstadoDaAtualizacao, MotivoDoBloqueio, PassoDaAplicacao } from "../atualizacao";
import type { PedidoAoAgente } from "../dominio";
import type { Conexao } from "./conexao";

export type IconeDaAtualizacao = "versao_nova" | "feito" | "alerta" | "sem_rede";

export interface BotaoDaAtualizacao {
  readonly rotulo: string;
  readonly acao: "aplicar" | "conferir";
  readonly principal: boolean;
}

/** O bloco do cartão do pé, entre a lista das conexões e quem usa. */
export interface AvisoDaAtualizacao {
  readonly icone: IconeDaAtualizacao;
  readonly titulo: string;
  readonly textos: readonly string[];
  readonly botao: BotaoDaAtualizacao | null;
  /** Por que o botão está apagado agora. O botão continua lá. */
  readonly trava: string | null;
  /** O bloqueio ou a falha que o vendedor resolve pelo agente: o passo e a mensagem pronta, embaixo dos textos. */
  readonly pedido?: PedidoAoAgente;
}

/** O aviso de Atualizando, no canto inferior esquerdo da tela, por cima de tudo. Só em `atualizando`. */
export interface AndamentoDaAtualizacao {
  readonly titulo: string;
  readonly texto: string;
  /** A barra, de 0 a 100: avança por passo, sem medir o download. */
  readonly progresso: number;
}

/** O que o painel mostra da atualização, em toda tela. */
export interface VistaDaAtualizacao {
  /** A linha da versão, na lista aberta das conexões. */
  readonly versao: string;
  /** Texto puro, que veio da rede no manifesto assinado. */
  readonly oQueMuda: readonly string[];
  readonly aviso: AvisoDaAtualizacao | null;
  /** Em `atualizando`, o aviso do canto da tela toma o lugar do aviso do cartão do pé. */
  readonly andamento: AndamentoDaAtualizacao | null;
  /** O botão com ponto acima de quem usa, com a lateral recolhida. */
  readonly recolhida: { readonly rotulo: string } | null;
  readonly pontoNoMenu: boolean;
}

const PASSOS: { readonly [P in PassoDaAplicacao]: { readonly texto: string; readonly progresso: number } } = {
  baixando: { texto: "Baixando a versão nova", progresso: 20 },
  instalando: { texto: "Instalando a versão nova", progresso: 55 },
  reiniciando: { texto: "Reiniciando a Secretária", progresso: 85 },
};

/** O que é da máquina não passa sozinho: no lugar do botão, a frase. */
const IMPEDIMENTOS: readonly MotivoDoBloqueio[] = [
  "instalacao_de_desenvolvimento",
  "desenvolvimento_com_mudancas",
  "desenvolvimento_fora_da_branch_padrao",
  "desenvolvimento_sem_upstream",
  "bun_antigo",
];

function comBotao(botao: BotaoDaAtualizacao, bloqueio: Bloqueio | null): Pick<AvisoDaAtualizacao, "textos" | "botao" | "trava" | "pedido"> {
  if (bloqueio === null) return { textos: [], botao, trava: null };
  const pedido = comPedido(bloqueio.pedidoAoAgente);
  if (IMPEDIMENTOS.includes(bloqueio.motivo)) return { textos: [bloqueio.explicacao], botao: null, trava: null, ...pedido };
  return { textos: [], botao, trava: bloqueio.explicacao, ...pedido };
}

/** O estado que veio de um servidor anterior a este campo não o traz: sem pedido. */
function comPedido(pedido: PedidoAoAgente | null | undefined): Pick<AvisoDaAtualizacao, "pedido"> {
  return pedido === null || pedido === undefined ? {} : { pedido };
}

function arquivosMudados(n: number | null): string[] {
  if (n === null || n === 0) return [];
  return n === 1
    ? ["1 arquivo da Secretária tinha sido mudado neste computador. A versão nova o trocou e guardou uma cópia."]
    : [`${n} arquivos da Secretária tinham sido mudados neste computador. A versão nova os trocou e guardou uma cópia.`];
}

type Fase = EstadoDaAtualizacao["fase"];
type Parte = Pick<VistaDaAtualizacao, "oQueMuda" | "aviso"> & { readonly situacao: string | null; readonly rotulo: string; readonly andamento?: AndamentoDaAtualizacao };
type Montar<F extends Fase> = (estado: Extract<EstadoDaAtualizacao, { fase: F }>, conferindo: boolean) => Parte;

const SEM_AVISO = { oQueMuda: [], aviso: null, rotulo: "" } as const;

const POR_FASE: { readonly [F in Fase]: Montar<F> } = {
  nao_conferida: () => ({ ...SEM_AVISO, situacao: null }),
  em_dia: () => ({ ...SEM_AVISO, situacao: "em dia" }),
  versao_nova: ({ nova, bloqueio }) => ({
    situacao: `tem a ${nova.versao}`,
    rotulo: "Tem versão nova da Secretária",
    oQueMuda: nova.oQueMuda,
    aviso: { icone: "versao_nova", titulo: "Tem versão nova", ...comBotao({ rotulo: "Atualizar", acao: "aplicar", principal: true }, bloqueio) },
  }),
  atualizando: ({ para, passo }) => ({
    situacao: "atualizando",
    rotulo: "",
    oQueMuda: [],
    aviso: null,
    andamento: { titulo: `Atualizando para a ${para}`, texto: `${PASSOS[passo].texto}. Vai reiniciar; nada do que você aprovou se perde.`, progresso: PASSOS[passo].progresso },
  }),
  atualizado: ({ instalada, nucleoMudado }) => ({
    situacao: "atualizada",
    rotulo: "A Secretária foi atualizada",
    oQueMuda: [],
    aviso: {
      icone: "feito",
      titulo: `Atualizada para a ${instalada}`,
      textos: ["O agente que já estava aberto segue com as regras antigas até você abrir uma conversa nova.", ...arquivosMudados(nucleoMudado)],
      botao: null,
      trava: null,
    },
  }),
  falhou: ({ instalada, explicacao, pedidoAoAgente, nova, bloqueio }) => {
    const partes = comBotao({ rotulo: "Tentar de novo", acao: "aplicar", principal: true }, bloqueio);
    return {
      situacao: "não deu para atualizar",
      rotulo: "Não deu para atualizar a Secretária",
      oQueMuda: nova.oQueMuda,
      aviso: {
        icone: "alerta",
        titulo: "Não deu para atualizar",
        ...partes,
        ...comPedido(pedidoAoAgente ?? partes.pedido),
        textos: [`${explicacao} A Secretária continua na ${instalada} e funciona normalmente.`, ...partes.textos],
      },
    };
  },
  sem_internet: (_estado, conferindo) => ({
    situacao: "sem internet para conferir",
    rotulo: "Não deu para ver se tem versão nova",
    oQueMuda: [],
    aviso: {
      icone: "sem_rede",
      titulo: "Não deu para ver se tem versão nova",
      textos: ["Sem internet agora. A Secretária confere de novo quando você abrir o painel."],
      botao: { rotulo: conferindo ? "Conferindo" : "Tentar agora", acao: "conferir", principal: false },
      trava: null,
    },
  }),
};

const COM_PONTO_NO_MENU: readonly Fase[] = ["versao_nova", "falhou", "atualizado"];

/** `null` antes da primeira leitura: nada aparece, para não piscar um estado que não é o de agora. */
export function vistaDaAtualizacao(estado: EstadoDaAtualizacao | null, conferindo: boolean): VistaDaAtualizacao | null {
  if (estado === null) return null;
  const { situacao, rotulo, oQueMuda, aviso, andamento = null } = (POR_FASE[estado.fase] as Montar<Fase>)(estado, conferindo);
  return {
    versao: situacao === null ? `Secretária ${estado.instalada}` : `Secretária ${estado.instalada} · ${situacao}`,
    oQueMuda,
    aviso,
    andamento,
    recolhida: aviso === null ? null : { rotulo },
    pontoNoMenu: COM_PONTO_NO_MENU.includes(estado.fase),
  };
}

/**
 * A atualização começa sozinha quando a página vê versão nova sem nada que a segure: uma vez por carga de
 * página, com o canal aberto e sem outro pedido andando. `falhou` nunca dispara sozinho: o Tentar de novo é
 * do vendedor. Com algo ocupado agora, espera; quando o bloqueio some, com o painel aberto, dispara.
 */
export function deveAplicarSozinho(estado: EstadoDaAtualizacao | null, jaTentou: boolean, canal: Conexao["canal"], pedidoEmCurso: boolean): boolean {
  return !jaTentou && !pedidoEmCurso && canal === "aberto" && estado?.fase === "versao_nova" && estado.bloqueio === null;
}

/**
 * Um estado que chega depois de o servidor sumir no meio da atualização. A página só sabe mostrar a
 * versão em que carregou: outra versão recarrega, para o navegador pegar o painel novo, mas só depois
 * de ela dizer `atualizado`, para a página nova abrir com o aviso.
 */
export function lerNaVolta(versaoDaPagina: string, atual: EstadoDaAtualizacao | null, lido: EstadoDaAtualizacao): "mostrar" | "esperar" | "recarregar" {
  if (lido.instalada === versaoDaPagina) return "mostrar";
  return atual?.fase === "atualizando" && lido.fase !== "atualizado" ? "esperar" : "recarregar";
}

/** Se o canal caiu no meio da atualização e se a página já desistiu de esperar o servidor voltar. */
export interface Volta {
  readonly perdeu: boolean;
  readonly desistiu: boolean;
}

export const SEM_VOLTA: Volta = { perdeu: false, desistiu: false };

/** Fora de `atualizando`, a espera recomeça: o Tentar de novo depois de um `falhou` sonda só se o canal cair de novo. */
export function acompanharAVolta(volta: Volta, fase: Fase | null, canal: Conexao["canal"]): Volta {
  if (fase !== "atualizando") return volta.perdeu || volta.desistiu ? SEM_VOLTA : volta;
  if (canal === "sem_conexao" && !volta.perdeu) return { ...volta, perdeu: true };
  return volta;
}

/** O desenho: com o servidor fora do ar no meio da atualização, o painel pergunta a cada 2 s, por até 3 min. */
export const ESPERA_DA_SONDA_MS = 2_000;
export const PRAZO_DA_VOLTA_MS = 3 * 60_000;

export interface PortasDaSonda {
  agora(): number;
  esperar(ms: number): Promise<void>;
  /** A versão que `GET /api/info` diz, ou `null` sem resposta. */
  versaoNoAr(): Promise<string | null>;
  /** O estado com a sessão desta aba, ou `null` sem ela. */
  lerAtualizacao(): Promise<EstadoDaAtualizacao | null>;
  valendo(): boolean;
  receber(lido: EstadoDaAtualizacao): void;
  recarregar(): void;
}

/** Pergunta pelo servidor até ele voltar, a página desistir ou quem chamou parar. */
export async function sondarAVolta(versaoDaPagina: string | null, portas: PortasDaSonda): Promise<"parou" | "desistiu"> {
  const fim = portas.agora() + PRAZO_DA_VOLTA_MS;
  while (portas.valendo() && portas.agora() < fim) {
    await portas.esperar(ESPERA_DA_SONDA_MS);
    if (!portas.valendo()) return "parou";
    const versao = await portas.versaoNoAr();
    if (!portas.valendo()) return "parou";
    if (versao === null) continue;
    const lido = await portas.lerAtualizacao();
    if (!portas.valendo()) return "parou";
    if (lido !== null) portas.receber(lido);
    // Sem sessão no servidor novo (outra aba que não clicou): só a página nova sabe o que fazer.
    else if (versao !== versaoDaPagina) portas.recarregar();
  }
  return portas.valendo() ? "desistiu" : "parou";
}
