import { Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import type { Dia } from "../../dominio";
import type { IgnoradoNoMeuDia } from "../../tarefas";
import { Button } from "@/components/ui/button";
import { alvoDoIgnorado, celulasDoIgnorado, type AlvoDoDia } from "../meu-dia";
import { BotaoFechar, CabecalhoDaGaveta, CorpoDaGaveta, Gaveta, RodapeDaGaveta } from "./Gaveta";
import { LinhaEmColunas, ListaEmColunas } from "./Lista";

/** O nome da coluna dentro da célula, só na lista estreita: lá as células empilham e a fileira dos nomes some. */
function NaListaEstreita({ children }: { children: ReactNode }) {
  return <span className="@min-[60rem]:hidden">{children} </span>;
}

export interface PropsDosIgnorados {
  readonly hoje: Dia;
  readonly ocupado: boolean;
  /** Desfaz a marca pela rota de desfazer do tipo do item. `nome` vai no aviso. */
  readonly trazerDeVolta: (alvo: AlvoDoDia, nome: string) => void;
}

/** Um item fora do Meu dia: o que é, o nome, quem tirou, o motivo quando há, até quando, e Trazer de volta. */
export function LinhaDoIgnorado({ item, hoje, ocupado, trazerDeVolta }: PropsDosIgnorados & { item: IgnoradoNoMeuDia }) {
  const celulas = celulasDoIgnorado(item, hoje);
  return (
    <LinhaEmColunas
      lista="ignorados"
      celulas={[
        celulas.oQueE,
        celulas.nome,
        <>
          <NaListaEstreita>Quem ignorou:</NaListaEstreita>
          {celulas.quem}
        </>,
        celulas.motivo !== null && (
          <>
            <NaListaEstreita>Motivo:</NaListaEstreita>
            {celulas.motivo}
          </>
        ),
        celulas.ate,
      ]}
      acoes={
        <Button size="sm" disabled={ocupado} onClick={() => trazerDeVolta(alvoDoIgnorado(item), celulas.nome)}>
          <Undo2 aria-hidden />
          Trazer de volta
        </Button>
      }
    />
  );
}

/**
 * Tudo o que saiu do Meu dia, de você e do agente, numa lista em colunas na gaveta larga. Abre pelo botão
 * embaixo da lista do bloco, ou pelo endereço `#/meu-dia/ignorados`.
 */
export function GavetaDosIgnorados({ aberta, itens, fechar, ...props }: PropsDosIgnorados & { aberta: boolean; itens: readonly IgnoradoNoMeuDia[]; fechar: () => void }) {
  return (
    <Gaveta aberta={aberta} fechar={fechar} larga>
      <CabecalhoDaGaveta titulo="Itens ignorados" apoio="Ficam fora do Meu dia até o dia da volta, e voltam sozinhos se ainda estiverem pendentes." />
      <CorpoDaGaveta colado>
        {itens.length === 0 ? (
          <p className="px-5 py-5 text-sm text-muted-foreground sm:px-6">Nenhum item ignorado agora.</p>
        ) : (
          <ListaEmColunas lista="ignorados" rotulo="Itens ignorados" naGaveta>
            {itens.map((item) => (
              <LinhaDoIgnorado key={`${item.tipo}:${"canal" in item ? item.canal : ""}:${item.id}`} item={item} {...props} />
            ))}
          </ListaEmColunas>
        )}
      </CorpoDaGaveta>
      <RodapeDaGaveta>
        <BotaoFechar />
      </RodapeDaGaveta>
    </Gaveta>
  );
}
