import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type RespostaDaTarefa } from "../../nucleo/servidor";
import type { Tarefa } from "../../nucleo/tarefas";
import { subirPalco, type Palco } from "./palco";

setDefaultTimeout(30_000);

let palco: Palco;

beforeAll(async () => {
  palco = await subirPalco();
});

afterAll(async () => {
  await palco.limpar();
});

interface Envelope<T> {
  readonly ok: boolean;
  readonly dados: T;
  readonly erro?: { readonly codigo: string; readonly mensagem: string; readonly acao: string; readonly atual?: Tarefa };
}

async function json<T>(resposta: Response): Promise<{ status: number } & Envelope<T>> {
  return { status: resposta.status, ...((await resposta.json()) as Envelope<T>) };
}

const corpo = (valor: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(valor) });

async function criar(quem: "agente" | "painel", valor: unknown): Promise<RespostaDaTarefa> {
  const resposta = await json<RespostaDaTarefa>(await palco[quem]("/api/tarefas", corpo(valor)));
  if (!resposta.ok) throw new Error(`criar falhou: ${JSON.stringify(resposta.erro)}`);
  return resposta.dados;
}

describe("rotas de tarefa", () => {
  test("sem sessão nem Bearer, toda rota nova responde 401", async () => {
    const rotas: readonly (readonly [string, RequestInit])[] = [
      ["/api/tarefas", {}],
      ["/api/tarefas", corpo({ titulo: "x" })],
      ["/api/tarefas/qualquer", {}],
      ["/api/tarefas/qualquer/concluir", corpo({ versao: 1 })],
      ["/api/tarefas/qualquer/reabrir", corpo({ versao: 1 })],
      ["/api/meu-dia", {}],
    ];
    for (const [caminho, init] of rotas) {
      const resposta = await json(await palco.cru(caminho, init));
      expect([caminho, resposta.status, resposta.erro?.codigo]).toEqual([caminho, 401, "nao_autorizado"]);
    }
  });

  test("entrada fora do limite responde entrada_invalida sem gravar", async () => {
    const antes = (await json<{ tarefas: Tarefa[] }>(await palco.agente("/api/tarefas"))).dados.tarefas.length;
    const resposta = await json(await palco.painel("/api/tarefas", corpo({ titulo: "a".repeat(201) })));
    expect([resposta.status, resposta.erro?.codigo]).toEqual([400, "entrada_invalida"]);
    const depois = (await json<{ tarefas: Tarefa[] }>(await palco.agente("/api/tarefas"))).dados.tarefas.length;
    expect(depois).toBe(antes);
  });

  test("concluir com versão velha dá 409 com a tarefa atual, e repetir com a versão dela passa", async () => {
    const { tarefa } = await criar("agente", { tituloFixo: "enviar_material" });
    const adiada = await json<RespostaDaTarefa>(await palco.painel(`/api/tarefas/${tarefa.id}/adiar`, corpo({ versao: 1, para: "2099-01-01" })));
    expect(adiada.dados.tarefa).toMatchObject({ versao: 2, venceEm: "2099-01-01" });

    const velha = await json(await palco.agente(`/api/tarefas/${tarefa.id}/concluir`, corpo({ versao: 1 })));
    expect([velha.status, velha.erro?.codigo]).toEqual([409, "conflito_de_versao"]);
    expect(velha.erro?.atual).toMatchObject({ id: tarefa.id, versao: 2, venceEm: "2099-01-01" });

    const repetida = await json<RespostaDaTarefa>(
      await palco.agente(`/api/tarefas/${tarefa.id}/concluir`, corpo({ versao: velha.erro?.atual?.versao, proximoPasso: "Ligar para confirmar" })),
    );
    expect(repetida.dados.tarefa).toMatchObject({ estado: "concluida", versao: 3 });
    expect(repetida.dados.seguinte).toMatchObject({ titulo: "Próximo passo", estado: "aberta", venceEm: null, origem: "agente" });
  });

  test("listar filtra por estado", async () => {
    const abertas = (await json<{ tarefas: Tarefa[] }>(await palco.agente("/api/tarefas?estado=aberta"))).dados.tarefas;
    const concluidas = (await json<{ tarefas: Tarefa[] }>(await palco.agente("/api/tarefas?estado=concluida"))).dados.tarefas;
    expect(abertas.length).toBeGreaterThan(0);
    expect(abertas.every((t) => t.estado === "aberta")).toBe(true);
    expect(concluidas.length).toBeGreaterThan(0);
    expect(concluidas.every((t) => t.estado === "concluida")).toBe(true);
  });
});
