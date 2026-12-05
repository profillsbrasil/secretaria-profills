import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { CanalDeVinculo, DesfechoSemCartao, Instante, Resultado, Trecho } from "../dominio";
import { situacaoDoCartao, type Revisao } from "../revisao";
import type { BancoAberto, Drizzle } from "./abrir";
import { escritaCrm, revisaoDeConversa } from "./esquema";

type Transacao = Parameters<Parameters<Drizzle["transaction"]>[0]>[0];
export type LeitorDasRevisoes = Drizzle | Transacao;
type Linha = typeof revisaoDeConversa.$inferSelect;

export function trechoDaLinha(linha: Pick<Linha, "canal" | "conversa" | "primeiraId" | "primeiraEm" | "ultimaId" | "ultimaEm">): Trecho {
  return {
    canal: linha.canal,
    conversa: linha.conversa,
    primeira: { id: linha.primeiraId, em: linha.primeiraEm as Instante },
    ultima: { id: linha.ultimaId, em: linha.ultimaEm as Instante },
  };
}

export function linhaDoTrecho(trecho: Trecho) {
  return { canal: trecho.canal, conversa: trecho.conversa, primeiraId: trecho.primeira.id, primeiraEm: trecho.primeira.em, ultimaId: trecho.ultima.id, ultimaEm: trecho.ultima.em };
}

/**
 * As revisões de um canal, ou de uma conversa, na ordem em que foram gravadas. O desfecho `cartao` traz a
 * situação do cartão agora: o estado dele e se foi o agente quem o retirou.
 */
export function lerRevisoes(db: LeitorDasRevisoes, canal: CanalDeVinculo, conversa?: string): Revisao[] {
  // O SQL cru qualifica a coluna de fora: no `exists`, um `escrita_id` sem tabela seria o da própria `decisao`.
  const retirou = sql<number>`exists (select 1 from "decisao" as d where d."escrita_id" = "revisao_de_conversa"."escrita_id" and d."acao" = 'retirou')`;
  const filtro = conversa === undefined ? eq(revisaoDeConversa.canal, canal) : and(eq(revisaoDeConversa.canal, canal), eq(revisaoDeConversa.conversa, conversa));
  return db
    .select({ linha: revisaoDeConversa, estado: escritaCrm.estado, retirado: retirou })
    .from(revisaoDeConversa)
    .leftJoin(escritaCrm, eq(escritaCrm.id, revisaoDeConversa.escritaId))
    .where(filtro)
    .orderBy(asc(revisaoDeConversa.id))
    .all()
    .map(({ linha, estado, retirado }): Revisao => {
      const corpo = { trecho: trechoDaLinha(linha), revisadaEm: linha.revisadaEm as Instante };
      if (linha.desfecho !== "cartao") return { ...corpo, desfecho: linha.desfecho, cartao: null };
      if (linha.escritaId === null || estado === null) throw new Error(`a revisão ${linha.id} tem desfecho cartao sem cartão`);
      return { ...corpo, desfecho: "cartao", cartao: { id: linha.escritaId, situacao: situacaoDoCartao(estado, Boolean(retirado)) } };
    });
}

export function listarRevisoes(banco: BancoAberto, canal: CanalDeVinculo): Revisao[] {
  return lerRevisoes(banco.db, canal);
}

/** A origem de cada cartão que tem uma, pelo id do cartão. */
export function origensDosCartoes(db: LeitorDasRevisoes, escritaId?: string): Map<string, Trecho> {
  const filtro = escritaId === undefined ? isNotNull(revisaoDeConversa.escritaId) : eq(revisaoDeConversa.escritaId, escritaId);
  const origens = new Map<string, Trecho>();
  for (const linha of db.select().from(revisaoDeConversa).where(filtro).all()) {
    if (linha.escritaId !== null) origens.set(linha.escritaId, trechoDaLinha(linha));
  }
  return origens;
}

/**
 * Marca um trecho sem cartão. `decidir` é a regra pura, lida dentro da transação com as revisões da conversa
 * como estão: dois pedidos ao mesmo tempo não gravam o mesmo trecho duas vezes.
 */
export function marcarTrecho(
  banco: BancoAberto,
  trecho: Trecho,
  decidir: (revisoes: readonly Revisao[]) => Resultado<{ readonly revisao: Revisao; readonly nova: boolean }>,
): Resultado<{ readonly revisao: Revisao; readonly nova: boolean }> {
  return banco.db.transaction((tx) => {
    const decidido = decidir(lerRevisoes(tx, trecho.canal, trecho.conversa));
    if (!decidido.ok || !decidido.dados.nova) return decidido;
    const { revisao } = decidido.dados;
    tx.insert(revisaoDeConversa)
      .values({ ...linhaDoTrecho(revisao.trecho), desfecho: revisao.desfecho as DesfechoSemCartao, escritaId: null, revisadaEm: revisao.revisadaEm })
      .run();
    return decidido;
  });
}
