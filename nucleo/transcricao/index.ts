import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { caminhosDosDados, type Ambiente } from "../ambiente";
import { apagarChaveDeTranscricao, gravarChaveDeTranscricao, gravarTranscricao, lerChaveDeTranscricao, lerTranscricao, lerTranscricoes, type BancoAberto } from "../banco";
import { CofreIndisponivel, type Cofre, type Segredo } from "../cofre";
import type { Conectores } from "../conectores";
import {
  MODELO_DE_TRANSCRICAO,
  TAMANHO_MAXIMO_DO_AUDIO_BYTES,
  chaveDoAudio,
  falha,
  lerIdDeMensagem,
  lerJid,
  motivoSemTranscricao,
  ok,
  type EstadoDaTranscricao,
  type Resultado,
  type Transcricao,
} from "../dominio";
import type { Registro } from "../registro";
import { conferirChave, transcreverArquivo, type ResultadoDoServico } from "./xai";

export { finalDaChave } from "./xai";

/**
 * A transcrição de áudio do WhatsApp, a pedido e guardada. O mesmo áudio nunca é baixado nem transcrito duas vezes:
 * a transcrição guardada volta na hora, e pedidos simultâneos do mesmo áudio dividem uma execução só.
 */
export interface ServicoDeTranscricao {
  estado(): EstadoDaTranscricao;
  /** Confere a chave no serviço e, aceita, guarda no cofre. Recusada ou sem resposta, nada muda. Um pedido por vez. */
  salvarChave(chave: Segredo): Promise<Resultado<EstadoDaTranscricao>>;
  /** A transcrição do áudio `id` da conversa `conversa` (JID): a guardada, ou uma nova, guardada antes de voltar. */
  transcrever(conversa: string, id: string): Promise<Resultado<Transcricao>>;
  /** As transcrições guardadas destas mensagens, pela `chaveDoAudio`. Não chama nada de fora. */
  guardadas(mensagens: readonly { readonly conversa: string; readonly id: string }[]): ReadonlyMap<string, Transcricao>;
  /** No boot: a linha que diz "com chave" sem a chave no cofre volta a "sem chave". */
  reconciliar(): Promise<void>;
  /** Corta os pedidos ao serviço em voo. */
  parar(): void;
}

export interface DependenciasDaTranscricao {
  readonly ambiente: Pick<Ambiente, "dirDados" | "plataforma" | "xai" | "agora">;
  readonly banco: BancoAberto;
  readonly cofre: Cofre;
  readonly conectores: Pick<Conectores, "estado" | "lerMensagem" | "baixarMidia">;
  readonly registro: Registro;
  /** O estado do recurso mudou: o painel recebe o retrato novo. */
  aoMudar(): void;
  /** Só o teste troca. */
  readonly prazos?: { readonly conferirMs?: number; readonly transcreverMs?: number };
}

const CHAVE_NO_COFRE = "transcricao.chave";
const PRAZO_DA_CONFERENCIA_MS = 20_000;
/** Um áudio longo leva tempo no serviço; o prazo não segura o pedido além disso. */
const PRAZO_DA_TRANSCRICAO_MS = 180_000;

export function criarServicoDeTranscricao(deps: DependenciasDaTranscricao): ServicoDeTranscricao {
  const { ambiente, banco, cofre, conectores, registro } = deps;
  const pastaDosAudios = caminhosDosDados(ambiente).audios;
  // Um áudio que ficou de uma queda no meio de outra transcrição não é de ninguém.
  rmSync(pastaDosAudios, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  const emAndamento = new Map<string, Promise<Resultado<Transcricao>>>();
  const fim = new AbortController();
  let salvando: Promise<unknown> = Promise.resolve();

  const prazo = (ms: number) => AbortSignal.any([fim.signal, AbortSignal.timeout(ms)]);

  function semChave(): Resultado<never> {
    apagarChaveDeTranscricao(banco);
    deps.aoMudar();
    return falha("transcricao_sem_chave");
  }

  async function lerAChave(): Promise<Resultado<Segredo>> {
    try {
      const chave = await cofre.ler(CHAVE_NO_COFRE);
      return chave === null ? semChave() : ok(chave);
    } catch (erro) {
      if (erro instanceof CofreIndisponivel) return falha("interno", "O cofre de senhas do sistema não respondeu.");
      throw erro;
    }
  }

  function erroDoServico(resultado: Exclude<ResultadoDoServico, { tipo: "transcrita" }>): Resultado<never> {
    registro.aviso("transcricao.servico_falhou", { motivo: resultado.tipo === "fora_do_ar" ? resultado.motivo : resultado.tipo });
    switch (resultado.tipo) {
      case "recusada":
        return falha("transcricao_chave_recusada");
      case "grande_demais":
        return falha("audio_grande_demais");
      case "fora_do_ar": {
        const recusa = falha("transcricao_fora_do_ar", `O serviço de transcrição não respondeu (${resultado.motivo}).`);
        return resultado.esperaS === null || recusa.ok ? recusa : { ok: false, erro: { ...recusa.erro, esperaS: resultado.esperaS } };
      }
    }
  }

  async function baixarETranscrever(conversa: string, id: string): Promise<Resultado<Transcricao>> {
    if (lerChaveDeTranscricao(banco).fase === "sem_chave") return falha("transcricao_sem_chave");
    const mensagem = await conectores.lerMensagem(conversa, id);
    if (!mensagem.ok) return mensagem;
    const motivo = motivoSemTranscricao(mensagem.dados, ambiente.agora());
    if (motivo !== null) return falha(motivo);
    if (conectores.estado().whatsapp.fase !== "conectado") return falha("whatsapp_desconectado");
    const chave = await lerAChave();
    if (!chave.ok) return chave;

    const pasta = join(pastaDosAudios, randomUUID());
    mkdirSync(pasta, { recursive: true, mode: 0o700 });
    try {
      const baixada = await conectores.baixarMidia(conversa, id, pasta);
      if (!baixada.ok) return baixada;
      if (baixada.dados.tipo !== "audio") return falha("mensagem_nao_e_audio");
      if (Math.max(baixada.dados.bytes, statSync(baixada.dados.caminho).size) > TAMANHO_MAXIMO_DO_AUDIO_BYTES) return falha("audio_grande_demais");
      const servico = await transcreverArquivo(ambiente.xai, chave.dados, { caminho: baixada.dados.caminho, mime: baixada.dados.mime }, prazo(deps.prazos?.transcreverMs ?? PRAZO_DA_TRANSCRICAO_MS));
      if (servico.tipo !== "transcrita") return erroDoServico(servico);
      const guardada = gravarTranscricao(banco, {
        canal: "whatsapp",
        conversa,
        id,
        texto: servico.texto,
        idioma: servico.idioma,
        duracaoS: servico.duracaoS,
        modelo: MODELO_DE_TRANSCRICAO,
        transcritaEm: ambiente.agora(),
      });
      registro.info("transcricao.feita", { duracaoS: guardada.duracaoS });
      return ok(guardada);
    } finally {
      // O áudio do cliente não fica nesta máquina: sai no sucesso e na falha.
      rmSync(pasta, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  }

  return {
    estado: () => lerChaveDeTranscricao(banco),
    salvarChave(chave) {
      const pedido = salvando.then(async (): Promise<Resultado<EstadoDaTranscricao>> => {
        const conferida = await conferirChave(ambiente.xai, chave, prazo(deps.prazos?.conferirMs ?? PRAZO_DA_CONFERENCIA_MS));
        if (conferida.tipo === "recusada") return falha("transcricao_chave_recusada");
        if (conferida.tipo === "fora_do_ar") {
          registro.aviso("transcricao.conferencia_falhou", { motivo: conferida.motivo });
          return falha("transcricao_fora_do_ar", "Não deu para conferir a chave agora, e nada foi salvo.");
        }
        try {
          await cofre.gravar(CHAVE_NO_COFRE, chave);
        } catch (erro) {
          if (erro instanceof CofreIndisponivel) return falha("interno", "O cofre de senhas do sistema não respondeu, e a chave não foi salva.");
          throw erro;
        }
        gravarChaveDeTranscricao(banco, conferida.final, ambiente.agora());
        registro.info("transcricao.chave_salva", {});
        deps.aoMudar();
        return ok(lerChaveDeTranscricao(banco));
      });
      salvando = pedido.catch(() => {});
      return pedido;
    },
    transcrever(conversa, id) {
      if (lerJid(conversa) === null || lerIdDeMensagem(id) === null) return Promise.resolve(falha("entrada_invalida", "Confira o JID da conversa e o id da mensagem."));
      const guardada = lerTranscricao(banco, conversa, id);
      if (guardada !== null) return Promise.resolve(ok(guardada));
      const chave = chaveDoAudio(conversa, id);
      const andando = emAndamento.get(chave);
      if (andando !== undefined) return andando;
      const pedido = baixarETranscrever(conversa, id).finally(() => emAndamento.delete(chave));
      emAndamento.set(chave, pedido);
      return pedido;
    },
    guardadas(mensagens) {
      return new Map(lerTranscricoes(banco, mensagens).map((transcricao) => [chaveDoAudio(transcricao.conversa, transcricao.id), transcricao] as const));
    },
    async reconciliar() {
      if (lerChaveDeTranscricao(banco).fase === "sem_chave") return;
      try {
        if ((await cofre.ler(CHAVE_NO_COFRE)) === null) {
          apagarChaveDeTranscricao(banco);
          registro.aviso("transcricao.chave_sumiu_do_cofre", {});
          deps.aoMudar();
        }
      } catch (erro) {
        // Cofre fora do ar no boot: fica o estado gravado, e a próxima transcrição confere de novo.
        registro.aviso("transcricao.reconciliacao_falhou", { erro: erro instanceof Error ? erro.name : typeof erro });
      }
    },
    parar: () => fim.abort(),
  };
}
