import { describe, expect, test } from "bun:test";
import { lerEscrita, type ToolDeEscrita } from "./index";

const ATENDIMENTO = { cliente_id: 9201, assunto: "Ligação sobre o pedido", status: "Pendente", descricao: "Combinou retorno na sexta." };
const COMPROMISSO = { titulo: "Visita ao CANARIO Cliente", inicio: "2026-11-16 09:00", fim: "2026-11-16 10:30", descricao: "Levar a amostra.", cliente_id: 9201, tipo: "client" };
const CONTATO = { cliente_id: 9201, nome: "CANARIO Contato", telefone: "(11) 90000-0001", email: "canario@exemplo.invalid", cargo: "Compras", departamento: "Suprimentos", observacoes: "Prefere a tarde." };

function recusa(tool: ToolDeEscrita, dados: unknown): string {
  const lido = lerEscrita(tool, dados);
  if (lido.ok) throw new Error(`devia recusar: ${JSON.stringify(dados)}`);
  return lido.mensagem;
}

describe("recusa", () => {
  test("campo desconhecido, sem o valor na mensagem", () => {
    expect(recusa("registrar_atendimento", { ...ATENDIMENTO, prioridade: "CANARIO-VALOR" })).toBe("corpo: campo desconhecido: prioridade");
    expect(recusa("criar_contato", { ...CONTATO, foto: 1 })).toContain("foto");
  });

  test("campo obrigatório ausente e valor de outro tipo", () => {
    expect(recusa("registrar_atendimento", { assunto: "a", status: "Pendente" })).toContain("cliente_id");
    expect(recusa("registrar_atendimento", { ...ATENDIMENTO, cliente_id: "9201" })).toContain("cliente_id");
    expect(recusa("registrar_atendimento", "texto")).toContain("corpo");
  });

  test("fim tem de vir depois de inicio", () => {
    expect(recusa("criar_compromisso", { ...COMPROMISSO, fim: "2026-11-16 08:59" })).toBe("fim: precisa vir depois de inicio");
    expect(recusa("criar_compromisso", { ...COMPROMISSO, fim: "2026-11-16 09:00" })).toBe("fim: precisa vir depois de inicio");
    expect(lerEscrita("criar_compromisso", { ...COMPROMISSO, fim: "2026-11-16 09:01" }).ok).toBe(true);
  });

  test("a mensagem cita o campo e nunca o valor", () => {
    const mensagens = [
      recusa("registrar_atendimento", { ...ATENDIMENTO, assunto: "CANARIO-SEGREDO\u0007" }),
      recusa("criar_contato", { ...CONTATO, telefone: "CANARIO-SEGREDO" }),
      recusa("criar_contato", { ...CONTATO, email: "CANARIO-SEGREDO" }),
      recusa("criar_compromisso", { ...COMPROMISSO, inicio: "CANARIO-SEGREDO" }),
      recusa("registrar_atendimento", { ...ATENDIMENTO, status: "CANARIO-SEGREDO" }),
    ];
    for (const mensagem of mensagens) expect(mensagem).not.toContain("CANARIO-SEGREDO");
  });
});
