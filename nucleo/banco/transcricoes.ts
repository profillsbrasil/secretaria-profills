import { and, eq, inArray } from "drizzle-orm";
import type { EstadoDaTranscricao, Instante, Transcricao } from "../dominio";
import type { BancoAberto } from "./abrir";
import { chaveDeTranscricao, transcricao } from "./esquema";

type Linha = typeof transcricao.$inferSelect;

function daLinha(linha: Linha): Transcricao {
  return {
    canal: linha.canal,
    conversa: linha.conversa,
    id: linha.mensagemId,
    texto: linha.texto,
    idioma: linha.idioma,
    duracaoS: linha.duracaoS,
    modelo: linha.modelo,
    transcritaEm: linha.transcritaEm as Instante,
  };
}

export function lerTranscricao(banco: BancoAberto, conversa: string, id: string): Transcricao | null {
  const linha = banco.db
    .select()
    .from(transcricao)
    .where(and(eq(transcricao.canal, "whatsapp"), eq(transcricao.conversa, conversa), eq(transcricao.mensagemId, id)))
    .get();
  return linha === undefined ? null : daLinha(linha);
}

/** As transcrições guardadas de uma lista de mensagens, de qualquer conversa. Uma consulta por conversa. */
export function lerTranscricoes(banco: BancoAberto, mensagens: readonly { readonly conversa: string; readonly id: string }[]): readonly Transcricao[] {
  const porConversa = new Map<string, string[]>();
  for (const { conversa, id } of mensagens) porConversa.set(conversa, [...(porConversa.get(conversa) ?? []), id]);
  return [...porConversa].flatMap(([conversa, ids]) =>
    banco.db
      .select()
      .from(transcricao)
      .where(and(eq(transcricao.canal, "whatsapp"), eq(transcricao.conversa, conversa), inArray(transcricao.mensagemId, ids)))
      .all()
      .map(daLinha),
  );
}

/** Idempotente: a segunda gravação do mesmo áudio não muda a primeira. Devolve a que ficou guardada. */
export function gravarTranscricao(banco: BancoAberto, nova: Transcricao): Transcricao {
  banco.db
    .insert(transcricao)
    .values({
      canal: nova.canal,
      conversa: nova.conversa,
      mensagemId: nova.id,
      texto: nova.texto,
      idioma: nova.idioma,
      duracaoS: Math.max(0, Math.round(nova.duracaoS)),
      modelo: nova.modelo,
      transcritaEm: nova.transcritaEm,
    })
    .onConflictDoNothing()
    .run();
  return lerTranscricao(banco, nova.conversa, nova.id) ?? nova;
}

export function lerChaveDeTranscricao(banco: BancoAberto): EstadoDaTranscricao {
  const linha = banco.db.select().from(chaveDeTranscricao).where(eq(chaveDeTranscricao.id, 1)).get();
  return linha === undefined ? { fase: "sem_chave" } : { fase: "com_chave", final: linha.final, adicionadaEm: linha.adicionadaEm as Instante };
}

/** Grava os 4 últimos caracteres da chave que acabou de ir ao cofre. A troca de chave regrava a linha. */
export function gravarChaveDeTranscricao(banco: BancoAberto, final: string, adicionadaEm: Instante): void {
  banco.db
    .insert(chaveDeTranscricao)
    .values({ id: 1, final, adicionadaEm })
    .onConflictDoUpdate({ target: chaveDeTranscricao.id, set: { final, adicionadaEm } })
    .run();
}

/** O cofre perdeu a chave: o recurso volta a ficar sem chave. Apagar o que não existe não é erro. */
export function apagarChaveDeTranscricao(banco: BancoAberto): void {
  banco.db.delete(chaveDeTranscricao).where(eq(chaveDeTranscricao.id, 1)).run();
}
