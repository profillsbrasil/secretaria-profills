import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Sheet } from "@/components/ui/sheet";
import { GavetaCarregando } from "./Gaveta";

describe("a gaveta de todo o painel", () => {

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
