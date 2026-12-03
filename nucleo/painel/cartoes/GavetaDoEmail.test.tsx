import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { verEmail } from "../../dominio";
import { Sheet } from "@/components/ui/sheet";
import { montarCena } from "../dev/cenas";
import { DetalheDaConta } from "./GavetaDoEmail";

const AGORA = new Date("2026-12-03T12:00:00Z");

function detalhe(cena: string, agora: Date): string {
  const { contas } = verEmail(montarCena(cena, AGORA)!.email);
  const conta = contas[0]!;
  return renderToStaticMarkup(
    <Sheet open>
      <DetalheDaConta conta={conta} contas={contas} agora={agora} livre fechar={() => {}} />
    </Sheet>,
  );
}

/** Os botões do rodapé e se cada um está desabilitado. */
function rodape(html: string): string[] {
  const footer = /<footer[^>]*>([\s\S]*)<\/footer>/.exec(html)?.[1] ?? "";
  return [...footer.matchAll(/<button([^>]*)>([^<]+)<\/button>/g)].map(([, atributos, texto]) => `${texto}${/\sdisabled=""/.test(atributos ?? "") ? " (segurado)" : ""}`);
}

describe("gaveta da conta com o servidor em espera", () => {
  test("mostra a hora da próxima tentativa e segura Conectar até lá", () => {
    const html = detalhe("email-servidor-em-espera", AGORA);
    expect(html).toContain("Próxima tentativa às 9h14.");
    expect(html).toContain("Só o servidor deste e-mail não respondeu.");
    expect(rodape(html)).toEqual(["Remover", "Conectar (segurado)"]);
  });

  test("conectada, segura Testar e deixa Desconectar", () => {
    expect(rodape(detalhe("email-conectada-em-espera", AGORA))).toEqual(["Remover", "Desconectar", "Testar (segurado)"]);
  });

  test("passada a hora, os botões voltam sozinhos e o aviso some", () => {
    const depois = new Date(AGORA.getTime() + 15 * 60_000);
    const html = detalhe("email-servidor-em-espera", depois);
    expect(html).not.toContain("Próxima tentativa");
    expect(rodape(html)).toEqual(["Remover", "Conectar"]);
  });
});
