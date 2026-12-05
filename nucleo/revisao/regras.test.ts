import { describe, expect, test } from "bun:test";
import { lerTelefone, paraOLeitor, type Resultado } from "../dominio";
import { clienteParaRevisar } from "./regras";

const doAgente = (resultado: Resultado<unknown>) => {
  if (resultado.ok) throw new Error("era para falhar");
  return paraOLeitor(resultado.erro, "agente");
};

describe("conversa sem cliente na revisão", () => {
  test("número que o CRM não consultou manda sincronizar, e a ação não manda escolher no painel", () => {
    const erro = doAgente(clienteParaRevisar(lerTelefone("+5541999990001"), undefined));
    expect(erro.codigo).toBe("vinculo_pendente");
    expect(erro.mensagem).toContain("`bun secretaria sincronizar`");
    expect(`${erro.mensagem} ${erro.acao}`).not.toContain("no painel");
  });

  test("conversa sem número conhecido manda conferir no WhatsApp, sem escolher no painel", () => {
    const erro = doAgente(clienteParaRevisar(null, undefined));
    expect(erro.codigo).toBe("vinculo_pendente");
    expect(erro.mensagem).toContain("conferir a conversa no WhatsApp");
    expect(`${erro.mensagem} ${erro.acao}`).not.toContain("no painel");
  });
});
