import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PROBLEMAS } from "../dominio";
import { PedidoAoAgente } from "./PedidoAoAgente";

const PEDIDO = PROBLEMAS.whatsapp_binario_ausente.pedidoAoAgente;

function texto(html: string): string {
  return html
    .replace(/<[^>]+>/g, "\n")
    .split("\n")
    .map((linha) => linha.trim())
    .filter((linha) => linha !== "")
    .join(" | ");
}

describe("pedido ao agente", () => {
  test("o passo, o rótulo, a mensagem num bloco, Copiar mensagem com texto e o que fazer depois, nesta ordem", () => {
    const html = renderToStaticMarkup(<PedidoAoAgente pedido={PEDIDO} prefixo="O que fazer:" />);
    expect(texto(html)).toBe(
      [
        "O que fazer:",
        "Instale o programa do WhatsApp.",
        "Mande esta mensagem para o seu agente:",
        PEDIDO.mensagem,
        "Copiar mensagem",
        "Quando o agente terminar, clique em Testar.",
      ].join(" | "),
    );
    // A mensagem fica num bloco que se seleciona inteiro, para copiar sem o botão.
    expect(html).toMatch(/<p[^>]*class="[^"]*select-all[^"]*"[^>]*>Instale de novo a Secretária Profills/);
    // O botão tem texto: nunca um ícone sozinho.
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>.*Copiar mensagem<\/button>/);
    // O aviso de copiada entra numa região que o leitor de tela anuncia.
    expect(html).toContain('role="status"');
  });

  test("sem depois, não sobra parágrafo vazio", () => {
    const html = renderToStaticMarkup(<PedidoAoAgente pedido={{ ...PEDIDO, depois: null }} />);
    expect(texto(html)).not.toContain("Quando o agente terminar");
    expect(texto(html).startsWith("Instale o programa do WhatsApp.")).toBe(true);
  });
});
