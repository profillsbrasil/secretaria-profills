import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textoExterno, type Instante, type Trecho } from "../dominio";
import { novoCartao, type CartaoDaEscrita } from "../escritas";
import { decidirMarcacao, marcaDaConversa, recusaDaOrigem } from "../revisao";
import { PASTA_DO_NUCLEO, abrirBanco, inserirCartao, lerCartao, listarCartoes, listarRevisoes, marcarTrecho, migrar, mudarCartao, prepararBanco, type BancoAberto } from "./index";

const T0 = "2026-11-14T12:00:00.000Z" as Instante;
const pastas: string[] = [];
const abertos: BancoAberto[] = [];

function preparar(): BancoAberto {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-revisoes-"));
  pastas.push(pasta);
  const banco = prepararBanco({ caminho: join(pasta, "secretaria.db"), caminhoDoVendedor: join(pasta, "meu.db"), dirBackups: join(pasta, "backups"), pastaDoVendedor: join(pasta, "meu"), agora: T0 });
  abertos.push(banco);
  return banco;
}

afterEach(() => {
  for (const banco of abertos.splice(0)) banco.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

const CONVERSA = "5541999990001@s.whatsapp.net";
const em = (hora: string) => `2026-11-13T${hora}.000Z` as Instante;
const trecho = (de: string, ate: string, ids: readonly [string, string] = [`m-${de}`, `m-${ate}`]): Trecho => ({
  canal: "whatsapp",
  conversa: CONVERSA,
  primeira: { id: ids[0], em: em(de) },
  ultima: { id: ids[1], em: em(ate) },
});

function cartao(id: string, origem: Trecho | null): CartaoDaEscrita {
  return novoCartao({
    id,
    escrita: { tool: "registrar_atendimento", dados: { cliente_id: 9201, assunto: "Ligação", status: "Pendente" } },
    cliente: { id: 9201, conferido: true, nome: textoExterno("CANARIO Cliente 9201"), cidade: null },
    confiraOCliente: false,
    agora: T0,
    origem,
  });
}

describe("trecho revisado no banco", () => {
  test("o cartão com origem volta com ela, e a origem vira a marca da conversa", () => {
    const banco = preparar();
    const origem = trecho("10:00:00", "11:00:00");
    expect(inserirCartao(banco, cartao("a", origem))).toEqual({ inserido: true, cartao: cartao("a", origem) });
    expect(lerCartao(banco, "a")?.origem).toEqual(origem);
    expect(listarCartoes(banco).map((c) => c.origem)).toEqual([origem]);
    const revisoes = listarRevisoes(banco, "whatsapp");
    expect(revisoes).toEqual([{ trecho: origem, revisadaEm: T0, desfecho: "cartao", cartao: { id: "a", situacao: "vivo" } }]);
    expect(marcaDaConversa(revisoes)?.trecho.ultima.id).toBe("m-11:00:00");
  });

  test("uma queda entre o cartão e o trecho não deixa um sem o outro: a transação desfaz o cartão", () => {
    const banco = preparar();
    // O trecho que o banco recusa (a primeira depois da última) faz o insert dele falhar depois do insert do cartão.
    const ruim = trecho("11:00:00", "10:00:00");
    expect(() => inserirCartao(banco, cartao("a", ruim))).toThrow();
    expect(lerCartao(banco, "a")).toBeNull();
    expect(banco.sqlite.query("SELECT count(*) AS n FROM escrita_crm").get()).toEqual({ n: 0 });
    expect(listarRevisoes(banco, "whatsapp")).toEqual([]);
  });

  test("a recusa lida dentro da transação não grava nada", () => {
    const banco = preparar();
    inserirCartao(banco, cartao("a", trecho("10:00:00", "11:00:00")));
    const segundo = inserirCartao(banco, cartao("b", trecho("10:30:00", "12:00:00")), (revisoes) => {
      const recusa = recusaDaOrigem(trecho("10:30:00", "12:00:00"), revisoes);
      return recusa === null ? null : { ok: false, erro: { codigo: recusa.codigo, mensagem: recusa.escritaId, acao: "" } };
    });
    expect(segundo).toEqual({ recusa: { ok: false, erro: { codigo: "trecho_com_cartao", mensagem: "a", acao: "" } } });
    expect(lerCartao(banco, "b")).toBeNull();
    expect(listarRevisoes(banco, "whatsapp")).toHaveLength(1);
  });

  test("o cartão descartado pelo vendedor e o retirado pelo agente saem com situações diferentes", () => {
    const banco = preparar();
    const a = cartao("a", trecho("10:00:00", "11:00:00"));
    const b = cartao("b", trecho("12:00:00", "13:00:00"));
    inserirCartao(banco, a);
    inserirCartao(banco, b);
    expect(mudarCartao(banco, "a", { acao: "descartar", hash: a.hash, versao: 1 }, "painel", T0).ok).toBe(true);
    expect(mudarCartao(banco, "b", { acao: "retirar" }, "agente", T0).ok).toBe(true);
    const revisoes = listarRevisoes(banco, "whatsapp");
    expect(revisoes.map((r) => r.cartao?.situacao)).toEqual(["descartado", "retirado"]);
    // O retirado não conta: a marca é o trecho descartado, e o trecho retirado aceita outro cartão.
    expect(marcaDaConversa(revisoes)?.cartao?.id).toBe("a");
    expect(recusaDaOrigem(trecho("12:00:00", "13:00:00"), revisoes)).toBeNull();
    expect(recusaDaOrigem(trecho("10:30:00", "10:40:00"), revisoes)).toEqual({ codigo: "trecho_descartado", escritaId: "a" });
  });

  test("marcar o mesmo trecho com o mesmo desfecho não grava outro", () => {
    const banco = preparar();
    const alvo = trecho("10:00:00", "11:00:00");
    const decidir = (agora: Instante) => (revisoes: Parameters<typeof marcaDaConversa>[0]) => decidirMarcacao({ trecho: alvo, desfecho: "nada_a_registrar", revisoes, agora });
    const primeira = marcarTrecho(banco, alvo, decidir(T0));
    const segunda = marcarTrecho(banco, alvo, decidir("2026-11-14T13:00:00.000Z" as Instante));
    expect(primeira.ok && primeira.dados.nova).toBe(true);
    expect(segunda.ok && segunda.dados).toEqual({ nova: false, revisao: { trecho: alvo, revisadaEm: T0, desfecho: "nada_a_registrar", cartao: null } });
    expect(listarRevisoes(banco, "whatsapp")).toHaveLength(1);
  });

  test("UPDATE e DELETE na revisão falham, e o CHECK liga o desfecho cartao ao id do cartão", () => {
    const banco = preparar();
    marcarTrecho(banco, trecho("10:00:00", "11:00:00"), (revisoes) => decidirMarcacao({ trecho: trecho("10:00:00", "11:00:00"), desfecho: "ja_no_crm", revisoes, agora: T0 }));
    expect(() => banco.sqlite.run("UPDATE revisao_de_conversa SET desfecho = 'nada_a_registrar'")).toThrow("revisao_de_conversa só aceita inserção");
    expect(() => banco.sqlite.run("DELETE FROM revisao_de_conversa")).toThrow("revisao_de_conversa só aceita inserção");
    const inserir = (desfecho: string, escrita: string | null) => () =>
      banco.sqlite.run(
        "INSERT INTO revisao_de_conversa (canal, conversa, primeira_id, primeira_em, ultima_id, ultima_em, desfecho, escrita_id, revisada_em) VALUES ('whatsapp', ?, 'x', ?, 'y', ?, ?, ?, ?)",
        [CONVERSA, em("12:00:00"), em("13:00:00"), desfecho, escrita, T0],
      );
    expect(inserir("cartao", null)).toThrow();
    expect(inserir("nada_a_registrar", "a")).toThrow();
    expect(inserir("outro", null)).toThrow();
  });
});

describe("migrações 0019 e 0020", () => {
  test("aplicam sobre uma base na 0018 com cartões, sem tocar neles, e deixam a tabela vazia e só de inserção", () => {
    const pasta = mkdtempSync(join(tmpdir(), "secretaria-migracao-revisao-"));
    pastas.push(pasta);
    const antigas = join(pasta, "ate-0018");
    mkdirSync(antigas);
    for (const nome of readdirSync(PASTA_DO_NUCLEO).filter((nome) => nome.endsWith(".sql") && nome < "0019")) copyFileSync(join(PASTA_DO_NUCLEO, nome), join(antigas, nome));
    const banco = abrirBanco(join(pasta, "secretaria.db"));
    abertos.push(banco);
    const comum = { trilha: "nucleo", dirBackups: join(pasta, "backups"), agora: T0 } as const;
    migrar(banco.sqlite, { ...comum, pasta: antigas });
    banco.sqlite.run(
      `INSERT INTO escrita_crm (id, tool, payload, hash, sinais, estado, versao, criada_em, atualizada_em, ordem) VALUES ('velho', 'criar_compromisso', '{"inicio":"2026-11-16 09:00","titulo":"Visita"}', '${"a".repeat(64)}', '{}', 'rascunho', 1, '${T0}', '${T0}', 1)`,
    );

    expect(migrar(banco.sqlite, { ...comum, pasta: PASTA_DO_NUCLEO }).aplicadas).toEqual(["0019_revisao_de_conversa", "0020_revisao_so_insercao", "0021_transcricao_de_audio"]);
    expect(lerCartao(banco, "velho")).toMatchObject({ id: "velho", estado: "rascunho", origem: null });
    expect(listarRevisoes(banco, "whatsapp")).toEqual([]);
    const gatilhos = (banco.sqlite.query("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'revisao_%'").all() as { name: string }[]).map((t) => t.name).sort();
    expect(gatilhos).toEqual(["revisao_de_conversa_sem_delete", "revisao_de_conversa_sem_update"]);
  });
});
