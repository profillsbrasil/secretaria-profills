import { ChevronLeft, ChevronRight, LoaderCircle, X } from "lucide-react";
import { useRef, type MutableRefObject, type ReactNode } from "react";
import type { ErroOperacao } from "../../dominio";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "cn";
import { AlertaDeErro } from "../cartoes/Cartao";

/**
 * A gaveta de todo o painel: flutua à direita com 640 px, sobre um véu de 25% de preto que deixa a lista
 * legível, e em tela estreita ocupa a tela toda. De cima para baixo: o cabeçalho com o título e o X no
 * canto; aberta de uma lista, a faixa de Anterior e Próximo; o corpo, que rola e fica com o espaço que
 * sobra; e o rodapé com as ações, colado na borda de baixo. Esc e clique no véu fecham, menos com
 * `segurar` ligado.
 */

/** A margem dos lados, a mesma no cabeçalho, na faixa, no corpo e no rodapé. */
const MARGEM = "px-5 sm:px-6";

/** Onde o item aberto está na lista de onde a gaveta abriu. Só existe com mais de um item. */
export interface PassoDaLista {
  readonly posicao: number;
  readonly total: number;
  /** `null` no primeiro, e com a edição aberta. */
  readonly anterior: (() => void) | null;
  /** `null` no último, e com a edição aberta. */
  readonly proximo: (() => void) | null;
}

/** A faixa fica, com Anterior e Próximo apagados: o cabeçalho não pula enquanto a edição está aberta. */
export function passoParado(passo: PassoDaLista | null): PassoDaLista | null {
  return passo === null ? null : { ...passo, anterior: null, proximo: null };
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
          // Todo botão da gaveta tem a mesma altura: 44 px no celular, 36 px no computador.
          "[&_[data-size]]:h-11 md:[&_[data-size]]:h-9",
          larga ? "sm:w-[min(1200px,calc(94vw-12px))]" : "sm:w-[min(640px,calc(94vw-12px))]",
        )}
      >
        {children}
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

/** A faixa embaixo do cabeçalho: Anterior na borda esquerda, "2 de 8" no meio e Próximo na borda direita. */
function NavegacaoDaLista({ passo }: { passo: PassoDaLista }) {
  return (
    <nav aria-label="Itens da lista" className={cn("grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b py-2.5", MARGEM)}>
      <Button variant="outline" className="justify-self-start" disabled={passo.anterior === null} onClick={passo.anterior ?? undefined}>
        <ChevronLeft aria-hidden />
        Anterior
      </Button>
      <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
        {passo.posicao} de {passo.total}
      </span>
      <Button variant="outline" className="justify-self-end" disabled={passo.proximo === null} onClick={passo.proximo ?? undefined}>
        Próximo
        <ChevronRight aria-hidden />
      </Button>
    </nav>
  );
}

/**
 * O título inteiro (quebra a linha, não corta) com o X no canto, e embaixo dele uma linha de apoio com os
 * selos. Aberta de uma lista com mais de um item, a faixa de Anterior e Próximo vem logo embaixo.
 */
export function CabecalhoDaGaveta({ titulo, apoio, passo, children }: { titulo: string; apoio?: ReactNode; passo?: PassoDaLista | null; children?: ReactNode }) {
  return (
    <>
      {/* O X fica sempre no mesmo canto, fora do fluxo; o título deixa o lugar dele livre. */}
      <header className={cn("relative flex shrink-0 flex-col gap-3 border-b pt-4 pb-4", MARGEM)}>
        <div className="flex flex-col gap-1 pr-10 md:pr-8">
          <SheetTitle className="text-lg leading-snug font-semibold break-words">{titulo}</SheetTitle>
          {/* Os selos vão na linha do apoio, que tem a altura de um selo: com ou sem eles, a faixa embaixo não pula. */}
          {(apoio || children) && (
            <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
              {apoio && <span className="text-sm leading-snug break-words text-muted-foreground">{apoio}</span>}
              {children}
            </div>
          )}
        </div>
        <SheetClose asChild>
          <Button variant="ghost" size="icon" className="absolute top-2 right-2 size-11 md:top-3 md:right-3 md:size-9" aria-label="Fechar">
            <X aria-hidden />
          </Button>
        </SheetClose>
      </header>
      {passo && <NavegacaoDaLista passo={passo} />}
    </>
  );
}

/** O corpo fica com a altura que sobra e rola. `colado` tira a margem: a lista em colunas leva a própria, e as divisórias dela vão de borda a borda. */
export function CorpoDaGaveta({ colado = false, children }: { colado?: boolean; children: ReactNode }) {
  return <div className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", !colado && cn("gap-5 py-5", MARGEM))}>{children}</div>;
}

/**
 * As ações do item, coladas na borda de baixo, todas no mesmo tamanho. A principal vai por último, à
 * direita; `esquerda` fica no canto oposto, para o que tira o item (Descartar, Remover, Não é cliente,
 * Ignorar por 7 dias) ou desiste (Cancelar). `aviso` é uma linha de texto acima dos botões, como o
 * motivo de um botão apagado.
 */
export function RodapeDaGaveta({ esquerda, aviso, children }: { esquerda?: ReactNode; aviso?: ReactNode; children: ReactNode }) {
  return (
    <footer className={cn("flex shrink-0 flex-col gap-3 border-t py-4", MARGEM)}>
      {aviso}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {esquerda && <div className="mr-auto flex flex-wrap gap-2">{esquerda}</div>}
        {children}
      </div>
    </footer>
  );
}

/** O Fechar de toda gaveta sem ação própria: em contorno, à direita do rodapé. */
export function BotaoFechar() {
  return (
    <SheetClose asChild>
      <Button variant="outline">Fechar</Button>
    </SheetClose>
  );
}

/** A gaveta enquanto o item carrega ou quando ele não abre: o título, o andamento ou o erro, e Fechar. */
export function GavetaCarregando({ titulo, andamento, erro, passo }: { titulo: string; andamento: string; erro: ErroOperacao | null; passo: PassoDaLista | null }) {
  return (
    <>
      <CabecalhoDaGaveta titulo={titulo} passo={passo} />
      <CorpoDaGaveta>
        {erro ? (
          <AlertaDeErro erro={erro} />
        ) : (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            {andamento}
          </p>
        )}
      </CorpoDaGaveta>
      <RodapeDaGaveta>
        <BotaoFechar />
      </RodapeDaGaveta>
    </>
  );
}

/** O rótulo de um grupo de campos (legenda, título de seção), com a mesma letra do `Label` dos campos. */
export const ROTULO_DE_SECAO = "text-sm leading-none font-medium";

/** Os valores só para ler, em duas colunas, rótulo e valor, como texto. Em tela estreita, o rótulo vai em cima. */
export function Ficha({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-[9rem_minmax(0,1fr)]", className)}>{children}</dl>;
}

export function CampoDaFicha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-0.5 text-sm text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 leading-snug break-words whitespace-pre-wrap max-sm:-mt-2">{children}</dd>
    </>
  );
}
