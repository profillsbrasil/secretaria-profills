import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useRef, type MutableRefObject, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "cn";

/**
 * A gaveta de todo o painel: flutua à direita com 640 px, sobre um véu claro que deixa a lista
 * legível, e em tela estreita ocupa a tela toda. Cabeçalho com o tipo do item, o título que quebra
 * a linha e, aberta de uma lista, Anterior e Próximo; o corpo com o texto em 16 px; o rodapé com as
 * ações do item logo abaixo do conteúdo. Esc e clique no véu fecham, menos com `segurar` ligado.
 */

/** Onde o item aberto está na lista de onde a gaveta abriu. Só existe com mais de um item. */
export interface PassoDaLista {
  readonly posicao: number;
  readonly total: number;
  /** `null` no primeiro. */
  readonly anterior: (() => void) | null;
  /** `null` no último. */
  readonly proximo: (() => void) | null;
}

export function Gaveta({
  aberta,
  fechar,
  larga = false,
  segurar,
  focoDeReserva,
  fechou,
  children,
}: {
  aberta: boolean;
  fechar: () => void;
  /** Até 1200 px, para uma lista em colunas caber inteira. A gaveta de um item fica nos 640 px. */
  larga?: boolean;
  /** Ligado, Esc e o clique no véu não fecham: só os botões da própria gaveta saem dela. */
  segurar?: MutableRefObject<boolean>;
  /** Quem recebe o foco ao fechar quando quem abriu a gaveta já saiu da tela. */
  focoDeReserva?: () => Element | null;
  /** A animação de saída acabou: quem guarda o último conteúdo para ela pode esquecê-lo. */
  fechou?: () => void;
  children: ReactNode;
}) {
  const estavaAberta = useRef(false);
  const origem = useRef<Element | null>(null);
  // A gaveta abre por um botão ou pelo hash, sem `Dialog.Trigger`: quem tinha o foco ao abrir é quem o recebe ao fechar.
  if (aberta && !estavaAberta.current) origem.current = document.activeElement;
  estavaAberta.current = aberta;

  const devolverFoco = (evento: Event) => {
    evento.preventDefault();
    fechou?.();
    const valida = origem.current instanceof HTMLElement && origem.current.isConnected && origem.current !== document.body;
    const alvo = valida ? origem.current : (focoDeReserva?.() ?? null);
    if (alvo instanceof HTMLElement) alvo.focus({ preventScroll: true });
  };

  return (
    <Sheet open={aberta} onOpenChange={(abrir) => !abrir && fechar()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={focarNaAbertura}
        onCloseAutoFocus={devolverFoco}
        onEscapeKeyDown={(evento) => segurar?.current && evento.preventDefault()}
        onInteractOutside={(evento) => segurar?.current && evento.preventDefault()}
        overlayClassName="bg-black/25"
        className={cn(
          "inset-0 h-auto w-full gap-0 overflow-hidden border-0 bg-card p-0 text-base outline-none sm:inset-y-3 sm:right-3 sm:left-auto sm:max-w-none sm:rounded-2xl sm:border",
          larga ? "sm:w-[min(1200px,calc(94vw-12px))]" : "sm:w-[min(640px,calc(94vw-12px))]",
        )}
      >
        {children}
        {/* O espaço que sobra fica embaixo do rodapé: as ações ficam logo abaixo do conteúdo. */}
        <div aria-hidden className="flex-1" />
      </SheetContent>
    </Sheet>
  );
}

/** Ao abrir, o foco vai ao campo marcado com `data-foco-inicial`, ou à própria gaveta; o X é o primeiro Tab. */
function focarNaAbertura(evento: Event): void {
  evento.preventDefault();
  const gaveta = evento.currentTarget;
  if (!(gaveta instanceof HTMLElement)) return;
  const campo = gaveta.querySelector<HTMLElement>("[data-foco-inicial]");
  (campo ?? gaveta).focus({ preventScroll: true });
}

function NavegacaoDaLista({ passo }: { passo: PassoDaLista }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
      <Button variant="outline" size="sm" disabled={passo.anterior === null} onClick={passo.anterior ?? undefined}>
        <ChevronLeft aria-hidden />
        Anterior
      </Button>
      <span className="px-1 whitespace-nowrap">
        {passo.posicao} de {passo.total}
      </span>
      <Button variant="outline" size="sm" disabled={passo.proximo === null} onClick={passo.proximo ?? undefined}>
        Próximo
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );
}

/**
 * O tipo do item em letra pequena, o título inteiro (quebra a linha, não corta), a linha de apoio e os
 * selos. Aberta de uma lista com mais de um item, Anterior, "2 de 8" e Próximo ficam numa fileira própria.
 */
export function CabecalhoDaGaveta({ tipo, titulo, apoio, passo, children }: { tipo?: string; titulo: string; apoio?: ReactNode; passo?: PassoDaLista | null; children?: ReactNode }) {
  return (
    <header className="flex shrink-0 flex-col gap-3 border-b px-5 pt-4 pb-4 sm:px-6">
      {passo && <NavegacaoDaLista passo={passo} />}
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {tipo && <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{tipo}</p>}
          <SheetTitle className="text-lg leading-snug font-semibold break-words">{titulo}</SheetTitle>
          {apoio && <div className="text-[15px] leading-snug break-words text-muted-foreground">{apoio}</div>}
        </div>
        <SheetClose asChild>
          <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-2 shrink-0" aria-label="Fechar">
            <X aria-hidden />
          </Button>
        </SheetClose>
      </div>
      {children && <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** `colado` tira a margem: a lista em colunas leva a própria, e as divisórias dela vão de borda a borda. */
export function CorpoDaGaveta({ colado = false, children }: { colado?: boolean; children: ReactNode }) {
  return <div className={cn("flex min-h-0 shrink flex-col overflow-y-auto", !colado && "gap-5 px-5 py-5 sm:px-6")}>{children}</div>;
}

/** As ações do item. `esquerda` fica no canto oposto, longe da principal, como Descartar. */
export function RodapeDaGaveta({ esquerda, children }: { esquerda?: ReactNode; children: ReactNode }) {
  return (
    <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-5 py-4 sm:px-6">
      {esquerda && <div className="mr-auto flex flex-wrap gap-2">{esquerda}</div>}
      {children}
    </footer>
  );
}

export const ROTULO_DE_SECAO = "text-xs font-medium text-muted-foreground";

/** Os campos do item em duas colunas, rótulo e valor. Em tela estreita, o rótulo vai em cima. */
export function Ficha({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-[9rem_minmax(0,1fr)]", className)}>{children}</dl>;
}

export function CampoDaFicha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-0.5 text-sm text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 leading-snug break-words max-sm:-mt-2">{children}</dd>
    </>
  );
}
