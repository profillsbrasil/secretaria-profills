import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { instante, type EstadoDaTranscricao } from "../../dominio";
import { Sheet } from "@/components/ui/sheet";
import { seloDaTranscricao, textosDaGaveta } from "../transcricao";
import { ConteudoDaChave, Recursos } from "./Recursos";

const AGORA = new Date("2026-12-07T15:00:00Z");
const SEM: EstadoDaTranscricao = { fase: "sem_chave" };
const COM: EstadoDaTranscricao = { fase: "com_chave", final: "ABCD", adicionadaEm: instante(new Date("2026-12-07T12:05:00Z")) };

const linha = (estado: EstadoDaTranscricao) =>
  renderToStaticMarkup(<Recursos estado={estado} agora={AGORA} livre aberta={false} abrir={() => {}} fechar={() => {}} />);

const gaveta = (estado: EstadoDaTranscricao, conferindo = false) =>
  renderToStaticMarkup(
    <Sheet open>
      <ConteudoDaChave estado={estado} livre fechar={() => {}} conferindo={conferindo} setConferindo={() => {}} segurar={{ current: false }} />
    </Sheet>,
  );

/** Os botões, na ordem, com a variante e se estão apagados. */
function botoes(html: string): string[] {
  return [...html.matchAll(/<button([^>]*)>([^<]+)<\/button>/g)].map(([, atributos = "", texto]) => {
    const variante = /data-variant="([^"]+)"/.exec(atributos)?.[1] ?? "?";
    return `${texto} (${variante}${/\sdisabled=""/.test(atributos) ? ", apagado" : ""})`;
  });
}

describe("Recursos, em Conexões", () => {
  test("sem chave: Sem chave, o pedido ao administrador e Adicionar chave em destaque", () => {
    const html = linha(SEM);
    expect(html).toContain("Recursos");
    expect(html).toContain("Transcrição de áudio");
    expect(html).toContain("Transforma em texto os áudios do WhatsApp.");
    expect(html).toContain("Sem chave");
    expect(html).toContain("Peça a chave ao administrador do seu time.");
    expect(botoes(html)).toEqual(["Adicionar chave (default)"]);
  });

  test("com chave: Chave adicionada, o final da chave, quando foi adicionada e Trocar chave em contorno", () => {
    const html = linha(COM);
    expect(html).toContain("Chave adicionada");
    expect(html).toContain("Termina em ABCD");
    expect(html).toContain("Adicionada hoje às 9h05");
    expect(botoes(html)).toEqual(["Trocar chave (outline)"]);
  });

  test("o selo diz Conferindo enquanto o pedido de salvar anda, com ou sem chave", () => {
    expect(seloDaTranscricao(SEM, true)).toEqual({ tom: "andamento", texto: "Conferindo" });
    expect(seloDaTranscricao(COM, true)).toEqual({ tom: "andamento", texto: "Conferindo" });
    expect(textosDaGaveta(SEM).salvar).toBe("Salvar chave");
    expect(textosDaGaveta(COM).salvar).toBe("Salvar a chave nova");
  });
});

describe("a gaveta da chave", () => {
  test("adicionar: o campo de senha com Mostrar, o aviso de pedir ao administrador e Cancelar e Salvar chave", () => {
    const html = gaveta(SEM);
    expect(html).toContain("Chave de transcrição");
    expect(html).toContain('type="password"');
    expect(html).toContain("Não tem a chave? </span>Peça ao administrador do seu time na Profills. A chave entra só aqui: não mande a chave pelo chat do seu agente.");
    expect(html).not.toContain("A chave atual continua valendo");
    // Salvar começa apagado: o campo está vazio.
    expect(botoes(html)).toEqual(["Mostrar (outline)", "Cancelar (outline)", "Salvar chave (default, apagado)"]);
  });

  test("trocar: avisa que a chave atual vale até salvar a nova", () => {
    const html = gaveta(COM);
    expect(html).toContain("A chave atual continua valendo até você salvar a nova.");
    expect(botoes(html).at(-1)).toBe("Salvar a chave nova (default, apagado)");
  });

  test("conferindo: o rodapé diz que confere e nada se clica", () => {
    const html = gaveta(COM, true);
    expect(html).toContain("Conferindo a chave…");
    expect(botoes(html).every((botao) => botao.includes("apagado"))).toBe(true);
  });
});
