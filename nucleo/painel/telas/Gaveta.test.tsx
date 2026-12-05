import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Sheet } from "@/components/ui/sheet";
import { CabecalhoDaGaveta, CorpoDaGaveta, GavetaCarregando, RodapeDaGaveta, passoParado, type PassoDaLista } from "./Gaveta";

const PASSO: PassoDaLista = { posicao: 2, total: 3, anterior: () => {}, proximo: () => {} };

function desenhar(passo: PassoDaLista | null) {
  return renderToStaticMarkup(
    <Sheet open>
      <CabecalhoDaGaveta titulo="Ligar para confirmar a visita" apoio="Construtora Canário" passo={passo} />
      <CorpoDaGaveta>
        <p>corpo</p>
      </CorpoDaGaveta>
      <RodapeDaGaveta esquerda={<button>Descartar</button>}>
        <button>Concluir</button>
      </RodapeDaGaveta>
    </Sheet>,
  );
}

/** Os botões da faixa, na ordem, e se cada um está apagado. */
function faixa(html: string): string[] {
  const nav = /<nav[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
  return [...nav.matchAll(/<(button|span)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map(([, , atributos, miolo]) => `${(miolo ?? "").replace(/<[^>]+>/g, "")}${/\sdisabled=""/.test(atributos ?? "") ? " (apagado)" : ""}`);
}

describe("a gaveta de todo o painel", () => {
  test("de cima para baixo: o título com o X no canto, a faixa de Anterior e Próximo, o corpo e o rodapé, sem rótulo de tipo", () => {
    const html = desenhar(PASSO);
    const ordem = ["Ligar para confirmar a visita", 'aria-label="Fechar"', "<nav", ">corpo<", "<footer"].map((trecho) => html.indexOf(trecho));
    expect(ordem.every((posicao) => posicao >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    expect(html).not.toContain("uppercase");
    expect(faixa(html)).toEqual(["Anterior", "2 de 3", "Próximo"]);
  });

  test("sem lista, não há faixa, e o X fica no mesmo canto", () => {
    const html = desenhar(null);
    expect(html).not.toContain("<nav");
    expect(html).toContain('aria-label="Fechar"');
  });

  test("na edição, a faixa fica no lugar com Anterior e Próximo apagados", () => {
    expect(faixa(desenhar(passoParado(PASSO)))).toEqual(["Anterior (apagado)", "2 de 3", "Próximo (apagado)"]);
    expect(passoParado(null)).toBeNull();
  });

  test("o que vai no canto esquerdo vem antes da principal, no mesmo rodapé", () => {
    const rodape = /<footer[^>]*>([\s\S]*)<\/footer>/.exec(desenhar(null))?.[1] ?? "";
    expect(rodape.indexOf("Descartar")).toBeLessThan(rodape.indexOf("Concluir"));
  });

  test("carregando ou com erro: o título, o andamento ou o erro no corpo, e só Fechar em contorno", () => {
    const desenharCarga = (erro: Parameters<typeof GavetaCarregando>[0]["erro"]) =>
      renderToStaticMarkup(
        <Sheet open>
          <GavetaCarregando titulo="Tarefa" andamento="Abrindo a tarefa." erro={erro} passo={null} />
        </Sheet>,
      );
    const abrindo = desenharCarga(null);
    expect(abrindo).toContain('role="status"');
    expect(abrindo).toContain("Abrindo a tarefa.");
    const rodape = /<footer[^>]*>([\s\S]*)<\/footer>/.exec(abrindo)?.[1] ?? "";
    expect([...rodape.matchAll(/data-variant="(\w+)"[^>]*>([^<]+)</g)].map(([, variante, texto]) => `${texto} (${variante})`)).toEqual(["Fechar (outline)"]);
    const comErro = desenharCarga({ codigo: "nao_encontrado", mensagem: "A tarefa não existe mais.", acao: "Feche e veja a lista." });
    expect(comErro).toContain('role="alert"');
    expect(comErro).toContain("A tarefa não existe mais.");
    expect(comErro).not.toContain("Abrindo a tarefa.");
  });
});
