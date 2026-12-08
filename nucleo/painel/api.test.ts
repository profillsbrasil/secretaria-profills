import { describe, expect, test } from "bun:test";
import { criarApiDeTarefas, type Buscar } from "./api";

interface Chamada {
  readonly url: string;
  readonly init: RequestInit;
}

/** Uma API que guarda os pedidos e responde sempre o mesmo envelope. */
function comResposta(dados: unknown = {}): { readonly buscar: Buscar; readonly chamadas: Chamada[] } {
  const chamadas: Chamada[] = [];
  const buscar: Buscar = async (url, init) => {
    chamadas.push({ url, init });
    return Response.json({ v: 1, ok: true, dados });
  };
  return { buscar, chamadas };
}

const corpoDe = (chamada: Chamada | undefined) => JSON.parse(String(chamada?.init.body));

describe("pedidos da atualização", () => {
  test("abrir lê com busca, a releitura não busca, e conferir e aplicar são POST sem corpo", async () => {
    const { buscar, chamadas } = comResposta();
    const api = criarApiDeTarefas(buscar);
    await api.atualizacao(false);
    await api.atualizacao(true);
    await api.conferirAtualizacao();
    await api.aplicarAtualizacao();
    await api.info();
    expect(chamadas.map((c) => [c.init.method, c.url, c.init.body])).toEqual([
      ["GET", "/api/atualizacao", undefined],
      ["GET", "/api/atualizacao?releitura=1", undefined],
      ["POST", "/api/atualizacao/conferir", undefined],
      ["POST", "/api/atualizacao/aplicar", undefined],
      ["GET", "/api/info", undefined],
    ]);
  });
});

describe("pedidos das conversas de e-mail", () => {
  const ID = "e-0123456789abcdef";

  test("ignorar, desfazer e criar tarefa mandam o canal e o id do item", async () => {
    const { buscar, chamadas } = comResposta();
    const api = criarApiDeTarefas(buscar);
    await api.ignorar({ tipo: "conversa", canal: "email", id: ID });
    await api.desfazerIgnorado({ tipo: "conversa", canal: "email", id: ID });
    await api.criarDoMeuDia({ tipo: "conversa", canal: "email", id: ID }, "id-do-rascunho");
    expect(chamadas.map((c) => [c.url, corpoDe(c)])).toEqual([
      ["/api/ignorados", { tipo: "conversa", canal: "email", id: ID }],
      ["/api/ignorados/desfazer", { tipo: "conversa", canal: "email", id: ID }],
      ["/api/meu-dia/tarefas", { tipo: "conversa", canal: "email", id: ID, tarefaId: "id-do-rascunho" }],
    ]);
  });

  test("escolher o cliente e desfazer mandam o canal e o endereço como chave", async () => {
    const { buscar, chamadas } = comResposta();
    const api = criarApiDeTarefas(buscar);
    const alvo = { canal: "email", chave: "compras@cliente.exemplo.test" } as const;
    await api.escolherCliente(alvo, { clienteId: 9304 });
    await api.escolherCliente(alvo, { naoCliente: true });
    await api.desfazerEscolha(alvo);
    expect(chamadas.map((c) => [c.url, corpoDe(c)])).toEqual([
      ["/api/vinculos/escolher", { canal: "email", chave: "compras@cliente.exemplo.test", clienteId: 9304 }],
      ["/api/vinculos/escolher", { canal: "email", chave: "compras@cliente.exemplo.test", naoCliente: true }],
      ["/api/vinculos/desfazer", { canal: "email", chave: "compras@cliente.exemplo.test" }],
    ]);
  });
});

describe("pedidos das conversas do WhatsApp", () => {

  test("o erro da API chega inteiro, para a gaveta mostrar", async () => {
    const buscar: Buscar = async () => Response.json({ v: 1, ok: false, erro: { codigo: "vinculo_decidido", mensagem: "Este número já tem uma decisão.", acao: "Desfaça a decisão antes." } }, { status: 409 });
    const resposta = await criarApiDeTarefas(buscar).escolherCliente({ canal: "whatsapp", chave: "+5541999990002" }, { clienteId: 9202 });
    expect(resposta).toEqual({ ok: false, erro: { codigo: "vinculo_decidido", mensagem: "Este número já tem uma decisão.", acao: "Desfaça a decisão antes." } });
  });
});
