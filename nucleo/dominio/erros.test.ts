import { describe, expect, test } from "bun:test";
import { ERROS, paraOLeitor, pedidoAoAgenteDe } from "./erros";
import { PROBLEMAS } from "./tipos";

describe("problema cujo conserto é do agente", () => {
  test("o agente recebe o passo dele; o vendedor, o da tabela", () => {
    const erro = { codigo: "whatsapp_binario_ausente", mensagem: PROBLEMAS.whatsapp_binario_ausente.mensagem, acao: PROBLEMAS.whatsapp_binario_ausente.acao } as const;
    expect(paraOLeitor(erro, "vendedor")).toEqual(erro);
    expect(paraOLeitor(erro, "agente").acao).toContain("bun secretaria instalar");
    const semPasso = { codigo: "crm_inacessivel", mensagem: "x", acao: PROBLEMAS.crm_inacessivel.acao } as const;
    expect(paraOLeitor(semPasso, "agente")).toEqual(semPasso);
  });

  test("pedidoAoAgenteDe acha o pedido pelo código do erro ou do problema", () => {
    expect(pedidoAoAgenteDe("whatsapp_binario_ausente")?.passo).toBe("Instale o programa do WhatsApp.");
    expect(pedidoAoAgenteDe("servidor_fora_do_ar")).toBe(ERROS.servidor_fora_do_ar.pedidoAoAgente);
    expect(pedidoAoAgenteDe("entrada_invalida")).toBeNull();
    expect(pedidoAoAgenteDe("codigo_que_nao_existe")).toBeNull();
  });
});
