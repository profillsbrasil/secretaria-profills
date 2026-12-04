import type { IdDoBloco } from "./meu-dia";

/**
 * As colunas de cada lista do painel: um bloco do Meu dia, os itens ignorados (na gaveta) ou a tela Tarefas.
 * A linha não decide colunas: ela entrega uma célula por coluna desta tabela, na ordem, e as ações
 * vão sempre na última coluna, à direita. O compilador cobra o número de células de cada lista.
 */

export interface Coluna {
  /** O nome no cabeçalho. Vazio na coluna dos selos, que se explicam sozinhos. */
  readonly titulo: string;
  /** A trilha da grade. As colunas de texto encolhem até o mínimo e quebram a linha; as ações nunca encolhem. */
  readonly largura: string;
}

const TAREFA = { titulo: "Tarefa", largura: "minmax(12rem,2fr)" } as const;
const CLIENTE = { titulo: "Cliente", largura: "minmax(9rem,1.3fr)" } as const;
const PRAZO = { titulo: "Prazo", largura: "minmax(7rem,max-content)" } as const;
const SELOS = { titulo: "", largura: "minmax(0,max-content)" } as const;
/** As três listas de tarefas têm as mesmas colunas: a linha da tarefa é uma só. Sem data mostra o selo "Sem data". */
const DA_TAREFA = [TAREFA, CLIENTE, PRAZO] as const;

export const COLUNAS = {
  "fazer-hoje": DA_TAREFA,
  agenda: [
    { titulo: "Hora", largura: "minmax(4rem,max-content)" },
    { titulo: "Compromisso", largura: "minmax(12rem,2fr)" },
    CLIENTE,
    { titulo: "Tipo", largura: "minmax(6rem,max-content)" },
  ],
  "sem-data": DA_TAREFA,
  aprovar: [
    { titulo: "O que é", largura: "minmax(9rem,1fr)" },
    CLIENTE,
    { titulo: "Redigido", largura: "minmax(9rem,1.2fr)" },
  ],
  responder: [CLIENTE, { titulo: "Mensagens novas", largura: "minmax(10rem,1.6fr)" }, SELOS],
  propostas: [
    { titulo: "Proposta", largura: "minmax(5rem,max-content)" },
    CLIENTE,
    { titulo: "Enviada", largura: "minmax(8rem,1fr)" },
    { titulo: "Valor", largura: "minmax(6rem,max-content)" },
  ],
  "esperando-cliente": [CLIENTE, { titulo: "Última mensagem", largura: "minmax(10rem,1.6fr)" }, SELOS],
  "sem-atendimento": [CLIENTE, { titulo: "Cidade", largura: "minmax(7rem,1fr)" }, { titulo: "Sem atendimento", largura: "minmax(9rem,1fr)" }],
  ignorados: [
    { titulo: "O que é", largura: "minmax(7rem,max-content)" },
    { titulo: "Nome", largura: "minmax(9rem,1.2fr)" },
    { titulo: "Quem ignorou", largura: "minmax(7rem,max-content)" },
    { titulo: "Motivo", largura: "minmax(10rem,2fr)" },
    { titulo: "Até quando", largura: "minmax(7rem,max-content)" },
  ],
  tarefas: DA_TAREFA,
} as const satisfies { readonly [L in IdDoBloco | "ignorados" | "tarefas"]: readonly Coluna[] };

export type Lista = keyof typeof COLUNAS;

/** Troca cada item da tupla por `T`, guardando o tamanho. */
type Trocar<A, T> = { readonly [K in keyof A]: T };

/** As células de uma linha: uma por coluna da lista, na ordem dela. */
export type Celulas<L extends Lista, T> = Trocar<(typeof COLUNAS)[L], T>;

/** A grade da lista: as colunas e, no fim, a das ações, do tamanho dos botões enquanto couberem numa fileira. */
export function gradeDaLista(lista: Lista): string {
  return [...COLUNAS[lista].map((coluna: Coluna) => coluna.largura), "auto"].join(" ");
}
