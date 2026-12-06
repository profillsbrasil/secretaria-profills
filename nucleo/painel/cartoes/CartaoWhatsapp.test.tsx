import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PROBLEMAS, acoesPossiveis, instante, payloadQr, type ErroOperacao, type EstadoWhatsapp, type Telefone } from "../../dominio";
import { CartaoWhatsapp, pedidoDeParear } from "./CartaoWhatsapp";

const AGORA = new Date("2026-11-19T12:00:00Z");
const EM_3_MIN = instante(new Date("2026-11-19T12:03:00Z"));

function desenhar(estado: EstadoWhatsapp, erro: ErroOperacao | null = null): string {
  return renderToStaticMarkup(<CartaoWhatsapp estado={estado} acoes={acoesPossiveis(estado)} agora={AGORA} livre erro={erro} agir={() => {}} />);
}

const vezes = (html: string, trecho: string) => html.split(trecho).length - 1;

/** Os botões do rodapé, da esquerda para a direita, com a variante de cada um. */
function rodape(html: string): string[] {
  const footer = /<footer[^>]*>([\s\S]*)<\/footer>/.exec(html)?.[1] ?? "";
  return [...footer.matchAll(/<button[^>]*data-variant="([^"]+)"[^>]*>([^<]+)<\/button>/g)].map((casamento) => `${casamento[2]} (${casamento[1]})`);
}

describe("cartão do WhatsApp", () => {
  test("desconectado: o quadro do QR vazio, Usar código em contorno e Novo QR cheio, por último", () => {
    const html = desenhar({ fase: "desconectado" });
    expect(html).toContain("Conecte o WhatsApp de trabalho lendo um QR com o celular.");
    expect(html).toContain("Clique em Novo QR para gerar o QR.");
    expect(rodape(html)).toEqual(["Usar código (outline)", "Novo QR (default)"]);
  });

  test("pareando com o QR: Cancelar, Usar código e Novo QR, todos em contorno", () => {
    const html = desenhar({ fase: "pareando", meio: { tipo: "qr", qr: payloadQr("2@qr-de-teste"), emitidoEm: instante(AGORA) }, expiraEm: EM_3_MIN });
    expect(html).toContain('aria-label="QR para conectar o WhatsApp"');
    expect(rodape(html)).toEqual(["Cancelar (outline)", "Usar código (outline)", "Novo QR (outline)"]);
  });

  test("pareando enquanto o QR não chegou: os mesmos três botões", () => {
    const html = desenhar({ fase: "pareando", meio: { tipo: "iniciando" }, expiraEm: EM_3_MIN });
    expect(rodape(html)).toEqual(["Cancelar (outline)", "Usar código (outline)", "Novo QR (outline)"]);
  });

  test("pareando com o código: Cancelar e Voltar ao QR", () => {
    const html = desenhar({ fase: "pareando", meio: { tipo: "codigo", codigo: "K7QD-2MXP", telefone: "+5511912345678" as Telefone }, expiraEm: EM_3_MIN });
    expect(rodape(html)).toEqual(["Cancelar (outline)", "Voltar ao QR (outline)"]);
  });

  test("Novo QR em pareando repareia a rodada na tela; em desconectado, conecta", () => {
    const pareando: EstadoWhatsapp = { fase: "pareando", meio: { tipo: "qr", qr: payloadQr("2@qr-de-teste"), emitidoEm: instante(AGORA) }, expiraEm: EM_3_MIN };
    expect(pedidoDeParear(pareando, { meio: "qr" })).toEqual({ id: "whatsapp", acao: "reparear", corpo: { meio: "qr", rodada: EM_3_MIN } });
    expect(pedidoDeParear({ fase: "desconectado" }, { meio: "qr" })).toEqual({ id: "whatsapp", acao: "conectar", corpo: { meio: "qr" } });
  });

  test("sincronizando: o anel mostra a contagem real no padrão BR, sem porcentagem, e o prazo fica", () => {
    const html = desenhar({ fase: "sincronizando", mensagens: 1250, desde: instante(AGORA), expiraEm: instante(new Date("2026-11-19T12:30:00Z")) });
    expect(html).toContain('role="status" aria-label="1.250 mensagens copiadas"');
    expect(html).toContain(">1.250<");
    expect(html).toContain(">mensagens<");
    expect(html).toContain("Tempo máximo:");
    expect(html).not.toContain("%");
    expect(html).not.toContain("copiadas até agora");
  });

  test("sem o programa do WhatsApp: o passo literal, a mensagem pronta para o agente, Copiar mensagem e Testar, uma vez só", () => {
    const html = desenhar({ fase: "atencao", problema: { codigo: "whatsapp_binario_ausente", desde: instante(AGORA) }, conta: null });
    const pedido = PROBLEMAS.whatsapp_binario_ausente.pedidoAoAgente;
    expect(html).toContain("O programa do WhatsApp não está instalado nesta máquina.");
    expect(vezes(html, "Instale o programa do WhatsApp.")).toBe(1);
    expect(vezes(html, "Mande esta mensagem para o seu agente:")).toBe(1);
    expect(vezes(html, pedido.mensagem)).toBe(1);
    expect(html).toContain("Quando o agente terminar, clique em Testar.");
    expect(html).not.toContain("Rode a instalação de novo");
    expect(rodape(html)).toEqual(["Testar (outline)"]);
  });

  test("um erro de outra ação que passa pelo agente também traz a mensagem pronta", () => {
    const erro: ErroOperacao = { codigo: "servidor_fora_do_ar", mensagem: "O servidor da Secretária não está rodando.", acao: "Peça ao seu agente para abrir a Secretária de novo." };
    const html = desenhar({ fase: "desconectado" }, erro);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Abra de novo a Secretária Profills nesta máquina");
    expect(html).not.toContain(erro.acao);
  });
});
