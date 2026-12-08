import { describe, expect, test } from "bun:test";
import { paraOLeitor, type Resultado } from "../dominio";
import { clienteParaRevisar } from "./regras";

const doAgente = (resultado: Resultado<unknown>) => {
  if (resultado.ok) throw new Error("era para falhar");
  return paraOLeitor(resultado.erro, "agente");
};

describe("conversa sem cliente na revisão", () => {

  test("conversa sem número conhecido manda conferir no WhatsApp, sem escolher no painel", () => {
    const erro = doAgente(clienteParaRevisar(null, undefined));
    expect(erro.codigo).toBe("vinculo_pendente");
    expect(erro.mensagem).toContain("conferir a conversa no WhatsApp");
    expect(`${erro.mensagem} ${erro.acao}`).not.toContain("no painel");
  });
});
