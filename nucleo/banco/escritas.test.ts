import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textoExterno, type Instante } from "../dominio";
import { novoCartao, type CartaoDaEscrita, type ComandoDaEscrita, type Escrita } from "../escritas";
import {
  cartaoTemEdicao,
  decisoesDoCartao,
  inserirCartao,
  lerCartao,
  listarCartoes,
  mudarCartao,
  mudarCartaoEmSequencia,
  prepararBanco,
  type BancoAberto,
} from "./index";

const T0 = "2026-11-14T12:00:00.000Z" as Instante;
const T1 = "2026-11-14T12:05:00.000Z" as Instante;
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

function preparar(): { banco: BancoAberto; pasta: string } {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-escritas-"));
  pastas.push(pasta);
  const banco = prepararBanco({
    caminho: join(pasta, "secretaria.db"),
    caminhoDoVendedor: join(pasta, "meu.db"),
    dirBackups: join(pasta, "backups"),
    pastaDoVendedor: join(pasta, "meu"),
    agora: T0,
  });
  abertos.push(banco);
  return { banco, pasta };
}

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

const ESCRITA: Escrita = { tool: "registrar_atendimento", dados: { cliente_id: 9201, assunto: "Ligação sobre o pedido", status: "Pendente", descricao: "Combinou retorno na sexta." } };
const CLIENTE = { id: 9201, conferido: true, nome: textoExterno("CANARIO Cliente 9201"), cidade: textoExterno("Curitiba") } as const;

function cartao(id: string, extra: Partial<{ escrita: Escrita; cliente: CartaoDaEscrita["cliente"]; criadaEm: Instante; confiraOCliente: boolean }> = {}): CartaoDaEscrita {
  return novoCartao({ id, escrita: extra.escrita ?? ESCRITA, cliente: extra.cliente === undefined ? CLIENTE : extra.cliente, confiraOCliente: extra.confiraOCliente ?? false, agora: extra.criadaEm ?? T0 });
}

const aprovar = (c: CartaoDaEscrita): ComandoDaEscrita => ({ acao: "aprovar", hash: c.hash, versao: c.versao });

describe("cartão no banco", () => {

  test("mudar sem decisão (conferir cliente) só grava o cartão", () => {
    const { banco } = preparar();
    const c = cartao("a", { cliente: { id: 9201, conferido: false } });
    inserirCartao(banco, c);
    expect(mudarCartao(banco, "a", { acao: "conferir_cliente", ficha: { nome: textoExterno("CANARIO"), cidade: null } }, "servidor", T1).ok).toBe(true);
    expect(lerCartao(banco, "a")?.cliente).toEqual({ id: 9201, conferido: true, nome: textoExterno("CANARIO"), cidade: null });
    expect(decisoesDoCartao(banco, "a")).toEqual([]);
  });

  test("decisões em ordem, edição visível e retirar depois de editar recusado dentro da transação", () => {
    const { banco } = preparar();
    const c = cartao("a");
    inserirCartao(banco, c);
    expect(cartaoTemEdicao(banco, "a")).toBe(false);
    const editado = mudarCartao(banco, "a", { acao: "editar", hash: c.hash, versao: 1, campos: { descricao: "Texto do vendedor" } }, "painel", T1);
    if (!editado.ok) throw new Error(editado.erro.codigo);
    expect(cartaoTemEdicao(banco, "a")).toBe(true);
    expect(mudarCartao(banco, "a", { acao: "retirar" }, "agente", T1)).toMatchObject({ ok: false, erro: { codigo: "so_no_painel" } });
    const novo = editado.dados.cartao;
    mudarCartao(banco, "a", { acao: "descartar", hash: novo.hash, versao: novo.versao }, "painel", T1);
    expect(decisoesDoCartao(banco, "a").map((d) => [d.acao, d.hash])).toEqual([["editou", c.hash], ["descartou", novo.hash]]);
  });

  test("código de erro que esta versão não conhece (banco de uma versão mais nova) se lê como incerto, e a lista não quebra", () => {
    const { banco } = preparar();
    for (const id of ["a", "b"]) inserirCartao(banco, cartao(id));
    banco.sqlite.run("UPDATE escrita_crm SET estado = 'falhou', erro_codigo = 'codigo_de_uma_versao_futura', erro_detalhe = 'CANARIO futuro' WHERE id = 'a'");
    expect(listarCartoes(banco).map((c) => [c.id, c.estado, c.erro?.codigo ?? null])).toEqual([
      ["a", "falhou", "crm_escrita_incerta"],
      ["b", "rascunho", null],
    ]);
    expect(lerCartao(banco, "a")?.erro).toEqual({ codigo: "crm_escrita_incerta", detalhe: textoExterno("CANARIO futuro") });
  });
});

describe("sequência de comandos numa transação", () => {

  test("segundo passo recusado: nada do primeiro fica, nem a decisão", () => {
    const { banco } = preparar();
    const c = cartao("a");
    inserirCartao(banco, c);
    // `gravou` só sai de gravando: depois do aprovar, o cartão está aprovado e a regra recusa.
    const feito = mudarCartaoEmSequencia(
      banco,
      "a",
      [{ comando: aprovar(c), quem: "painel" }, { comando: { acao: "gravou", recibo: { id: 1, link: null } }, quem: "servidor" }],
      T1,
    );
    expect(feito.ok).toBe(false);
    expect(!feito.ok && feito.erro.codigo).toBe("estado_da_escrita");
    // O cartão em erro.atual é o gravado depois do desfazer, não o do passo intermediário.
    expect(!feito.ok && feito.erro.atual).toEqual(c);
    expect(lerCartao(banco, "a")).toMatchObject({ estado: "rascunho", versao: 1 });
    expect(decisoesDoCartao(banco, "a")).toEqual([]);
  });
});
