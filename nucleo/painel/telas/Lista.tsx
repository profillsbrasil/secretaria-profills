import type { CSSProperties, ReactNode } from "react";
import { cn } from "cn";
import { COLUNAS, gradeDaLista, type Celulas, type Coluna, type Lista } from "../colunas";

/**
 * Uma lista em colunas, com a fileira dos nomes no alto. A grade é da lista, e cada linha a herda
 * (`subgrid`): a coluna tem a mesma largura em todas as linhas. Com a lista estreita (menos de 60rem,
 * o que dá a janela de uns 1180 px com a lateral aberta), cada linha vira uma coluna só e a fileira
 * dos nomes some: cada célula precisa se entender sozinha.
 */
const LINHA = "col-span-full grid grid-cols-1 gap-x-4 px-4 md:px-5 @min-[60rem]:grid-cols-subgrid";

export function ListaEmColunas({ lista, rotulo, children }: { lista: Lista; rotulo?: string; children: ReactNode }) {
  return (
    <div className="@container">
      <ul aria-label={rotulo} style={{ "--grade": gradeDaLista(lista) } as CSSProperties} className="grid grid-cols-1 divide-y @min-[60rem]:grid-cols-(--grade)">
        <li aria-hidden className={cn(LINHA, "hidden items-end bg-muted/40 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase @min-[60rem]:grid")}>
          {COLUNAS[lista].map((coluna: Coluna, indice: number) => (
            <span key={indice}>{coluna.titulo}</span>
          ))}
          <span />
        </li>
        {children}
      </ul>
    </div>
  );
}

/**
 * Uma linha: uma célula por coluna da lista, a primeira em destaque e as outras apagadas, e as ações
 * na última coluna, coladas à direita. `embaixo` ocupa a linha inteira, como o passo de concluir.
 */
export function LinhaEmColunas<L extends Lista>({ celulas, acoes, embaixo }: { lista: L; celulas: Celulas<L, ReactNode>; acoes: ReactNode; embaixo?: ReactNode }) {
  return (
    <li className={cn(LINHA, "items-center gap-y-2 py-3")}>
      {(celulas as readonly ReactNode[]).map((celula, indice) => (
        <div key={indice} className={cn("min-w-0 break-words @max-[60rem]:empty:hidden", indice === 0 ? "text-[15px] leading-snug font-medium" : "text-sm leading-snug text-muted-foreground")}>
          {celula}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 @max-[60rem]:empty:hidden @min-[60rem]:justify-end">{acoes}</div>
      {embaixo && <div className="col-span-full">{embaixo}</div>}
    </li>
  );
}
