import { basename } from "node:path";
import { z } from "zod";
import type { Segredo } from "../cofre";
import { IDIOMA_DA_TRANSCRICAO, MODELO_DE_TRANSCRICAO, TERMOS_DA_TRANSCRICAO } from "../dominio";

/**
 * Borda com a API de voz do xAI. Único arquivo do recurso que revela a chave. Conferido na documentação em
 * 07/12/2026 (docs.grok.com, "Speech to Text" e a referência REST "Voice" e "Models"):
 *
 * - `POST /v1/stt`, multipart, com `file` por último; resposta `{ text, language, duration, words }`.
 * - `GET /v1/models`, autenticado e sem custo de uso: é a conferência da chave ao salvar.
 *
 * A doc não lista os erros do `/v1/stt`; os da medição desta sessão são 400, 401, 413, 429, 502 e 503.
 */

/** O que a conferência da chave achou. `fora_do_ar` cobre a rede desta máquina e o serviço que não respondeu. */
export type ConferenciaDaChave = { readonly tipo: "aceita"; readonly final: string } | { readonly tipo: "recusada" } | ForaDoAr;

interface ForaDoAr {
  readonly tipo: "fora_do_ar";
  /** Os segundos que o serviço pediu de espera (`Retry-After`), quando pediu. */
  readonly esperaS: number | null;
  /** Para o registro e o agente: o status HTTP ou `rede`. Nunca o corpo da resposta. */
  readonly motivo: string;
}

export type ResultadoDoServico =
  | { readonly tipo: "transcrita"; readonly texto: string; readonly idioma: string; readonly duracaoS: number }
  | { readonly tipo: "recusada" }
  | { readonly tipo: "grande_demais" }
  | ForaDoAr;

const formatoDaResposta = z.object({ text: z.string(), language: z.string().nullish(), duration: z.number().min(0) });

/** Os 4 últimos caracteres da chave: o painel os mostra para o vendedor reconhecer qual está salva. */
export function finalDaChave(chave: Segredo): string {
  return chave.revelar().slice(-4);
}

function esperaPedida(cabecalhos: Headers): number | null {
  const valor = Number(cabecalhos.get("retry-after"));
  return Number.isFinite(valor) && valor > 0 ? Math.ceil(valor) : null;
}

function foraDoAr(status: number | "rede" | "resposta_fora_do_formato", cabecalhos?: Headers): ForaDoAr {
  return { tipo: "fora_do_ar", esperaS: cabecalhos === undefined ? null : esperaPedida(cabecalhos), motivo: String(status) };
}

function autorizacao(chave: Segredo): Record<string, string> {
  return { Authorization: `Bearer ${chave.revelar()}` };
}

/** `GET /v1/models` com a chave. 401 e 403 são recusa; o resto, inclusive a rede, é "tente de novo": nada se salva. */
export async function conferirChave(raiz: URL, chave: Segredo, sinal: AbortSignal): Promise<ConferenciaDaChave> {
  let resposta: Response;
  try {
    resposta = await fetch(new URL("/v1/models", raiz), { headers: autorizacao(chave), signal: sinal, redirect: "error" });
  } catch {
    return foraDoAr("rede");
  }
  // O corpo não interessa: a resposta autenticada basta.
  await resposta.body?.cancel().catch(() => {});
  if (resposta.ok) return { tipo: "aceita", final: finalDaChave(chave) };
  if (resposta.status === 401 || resposta.status === 403) return { tipo: "recusada" };
  return foraDoAr(resposta.status, resposta.headers);
}

/** Manda o arquivo ao `POST /v1/stt` e lê a resposta. O arquivo segue de quem chamou, que o apaga. */
export async function transcreverArquivo(raiz: URL, chave: Segredo, arquivo: { readonly caminho: string; readonly mime: string | null }, sinal: AbortSignal): Promise<ResultadoDoServico> {
  const formulario = new FormData();
  formulario.append("model", MODELO_DE_TRANSCRICAO);
  formulario.append("language", IDIOMA_DA_TRANSCRICAO);
  formulario.append("format", "true");
  for (const termo of TERMOS_DA_TRANSCRICAO) formulario.append("keyterm", termo);
  // O serviço exige `file` como último campo do formulário.
  formulario.append("file", Bun.file(arquivo.caminho, { type: arquivo.mime ?? "audio/ogg" }), basename(arquivo.caminho));
  let resposta: Response;
  try {
    resposta = await fetch(new URL("/v1/stt", raiz), { method: "POST", headers: autorizacao(chave), body: formulario, signal: sinal, redirect: "error" });
  } catch {
    return foraDoAr("rede");
  }
  if (!resposta.ok) {
    await resposta.body?.cancel().catch(() => {});
    if (resposta.status === 401 || resposta.status === 403) return { tipo: "recusada" };
    return resposta.status === 413 ? { tipo: "grande_demais" } : foraDoAr(resposta.status, resposta.headers);
  }
  const lida = formatoDaResposta.safeParse(await resposta.json().catch(() => null));
  if (!lida.success) return foraDoAr("resposta_fora_do_formato");
  const idioma = lida.data.language?.trim() || IDIOMA_DA_TRANSCRICAO;
  return { tipo: "transcrita", texto: lida.data.text, idioma: idioma.slice(0, 35), duracaoS: lida.data.duration };
}
