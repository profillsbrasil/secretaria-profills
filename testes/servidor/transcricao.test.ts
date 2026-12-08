import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { caminhosDosDados } from "../../nucleo/ambiente";
import { AVISO_DA_TRANSCRICAO, TAMANHO_MAXIMO_DO_AUDIO_BYTES, type EstadoAgente, type EstadoPainel } from "../../nucleo/dominio";
import { rodar } from "../cli/rodar";
import { mensagemDoWacli, type LeiturasDoWacliFalso, type MensagemDoWacli } from "../falsos/wacli";
import { CHAVE_DO_XAI_FALSO, subirXaiFalso, type XaiFalso } from "../falsos/xai";
import { conectarWhatsappNoPalco, subirPalco, type Palco } from "./palco";

setDefaultTimeout(30_000);

let palco: Palco | null = null;
let xai: XaiFalso | null = null;

afterEach(async () => {
  await palco?.limpar();
  await xai?.parar();
  palco = null;
  xai = null;
});

const CLIENTE = "5511900000001@s.whatsapp.net";
const DIA_MS = 86_400_000;
const haDias = (dias: number) => new Date(Date.now() - dias * DIA_MS).toISOString().replace(/\.\d{3}Z$/, "Z");
const audio = (id: string, dias = 1, extra: Partial<MensagemDoWacli> = {}) =>
  mensagemDoWacli({ ChatJID: CLIENTE, MsgID: id, SenderJID: CLIENTE, Timestamp: haDias(dias), MediaType: "audio", Text: "[Audio]", ...extra });

const ID = { audio: "3EB0AUDIO001", outro: "3EB0AUDIO002", antigo: "3EB0AUDIO003", texto: "3EB0TEXTO004", perdido: "3EB0AUDIO005", grande: "3EB0AUDIO006", lento: "3EB0AUDIO007" } as const;

const LEITURAS: LeiturasDoWacliFalso = {
  mensagens: [
    audio(ID.audio),
    audio(ID.outro, 2),
    audio(ID.antigo, 93),
    mensagemDoWacli({ ChatJID: CLIENTE, MsgID: ID.texto, SenderJID: CLIENTE, Timestamp: haDias(1), Text: "pode me ligar?" }),
    audio(ID.perdido, 3),
    audio(ID.grande, 1),
    audio(ID.lento, 1),
  ],
  midias: {
    [ID.audio]: {},
    [ID.outro]: {},
    [ID.antigo]: {},
    [ID.perdido]: { erro: "media download failed: 410 Gone" },
    [ID.grande]: { bytes: TAMANHO_MAXIMO_DO_AUDIO_BYTES + 1 },
    [ID.lento]: { pausaMs: 400 },
  },
};

const json = { "Content-Type": "application/json" };
type Envelope<T> = { ok: true; dados: T } | { ok: false; erro: { codigo: string; mensagem: string; acao: string; esperaS?: number } };

async function subir(opcoes: { readonly conectar?: boolean } = {}): Promise<Palco> {
  const falso = (xai = subirXaiFalso());
  const p = (palco = await subirPalco({ xai: falso.raiz }));
  if (opcoes.conectar ?? true) await conectarWhatsappNoPalco(p, LEITURAS);
  else p.bancada.roteiro({ auth: [], sync: [], leituras: LEITURAS });
  await p.servidor.pronto;
  return p;
}

const salvar = (p: Palco, chave: string) => p.painel("/api/transcricao/chave", { method: "POST", headers: json, body: JSON.stringify({ chave }) });

async function comChave(p: Palco): Promise<void> {
  const resposta = (await (await salvar(p, CHAVE_DO_XAI_FALSO)).json()) as Envelope<unknown>;
  if (!resposta.ok) throw new Error(`a chave não salvou: ${JSON.stringify(resposta)}`);
}

async function transcrever<T = Record<string, unknown>>(p: Palco, id: string, quem: "agente" | "painel" = "agente"): Promise<Envelope<T>> {
  const resposta = await p[quem]("/api/whatsapp/audio/transcrever", { method: "POST", headers: json, body: JSON.stringify({ conversa: CLIENTE, id }) });
  return (await resposta.json()) as Envelope<T>;
}

const downloads = (p: Palco) => p.bancada.chamadas().filter((chamada) => chamada.args.includes("download"));
const pastaDosAudios = (p: Palco) => caminhosDosDados(p.bancada.ambiente).audios;
const audiosQueSobraram = (p: Palco) => (existsSync(pastaDosAudios(p)) ? readdirSync(pastaDosAudios(p), { recursive: true }) : []);
const codigo = (envelope: Envelope<unknown>) => (envelope.ok ? "ok" : envelope.erro.codigo);

describe("a chave de transcrição", () => {

  test("a chave aceita entra no estado do painel com os 4 últimos caracteres, e o agente vê só a fase", async () => {
    const p = await subir({ conectar: false });
    const eventos = await p.eventosDoPainel();
    const doAgente = await p.eventosDoAgente();
    expect(eventos.recebidos[0]?.transcricao).toEqual({ fase: "sem_chave" });

    const salva = (await (await salvar(p, CHAVE_DO_XAI_FALSO)).json()) as Envelope<EstadoPainel["transcricao"]>;
    expect(salva).toMatchObject({ ok: true, dados: { fase: "com_chave", final: "ABCD" } });
    const comChaveNoPainel = await eventos.ate((estado) => estado.transcricao.fase === "com_chave", "chave adicionada");
    expect(comChaveNoPainel.transcricao).toMatchObject({ fase: "com_chave", final: "ABCD" });
    await doAgente.ate((estado: EstadoAgente) => estado.transcricao.fase === "com_chave", "o agente vê a fase");

    const estadoDoAgente = (await (await p.agente("/api/estado")).json()) as Envelope<EstadoAgente>;
    expect(estadoDoAgente.ok && estadoDoAgente.dados.transcricao).toEqual({ fase: "com_chave" });
    const diagnostico = (await (await p.agente("/api/diagnostico")).json()) as Envelope<{ transcricao: Record<string, unknown> }>;
    expect(diagnostico.ok && Object.keys(diagnostico.dados.transcricao).sort()).toEqual(["adicionadaEm", "fase"]);
    // A chave não volta ao agente em lugar nenhum, nem o final dela.
    for (const visto of p.vistoPeloAgente) expect(visto.includes("CANARIO-chave") || visto.includes("ABCD")).toBe(false);
  });

  test("chave recusada não é salva, e a chave atual continua valendo", async () => {
    const p = await subir({ conectar: false });
    await comChave(p);
    const recusada = (await (await salvar(p, "xai-outra-chave-que-nao-vale")).json()) as Envelope<unknown>;
    expect(codigo(recusada)).toBe("transcricao_chave_recusada");
    const estado = (await (await p.painel("/api/estado")).json()) as Envelope<EstadoPainel>;
    expect(estado.ok && estado.dados.transcricao).toMatchObject({ fase: "com_chave", final: "ABCD" });
  });

  test("com o serviço fora do ar, nada é salvo e o erro manda tentar de novo", async () => {
    const p = await subir({ conectar: false });
    if (xai) xai.botoes.statusDosModelos = 503;
    const fora = (await (await salvar(p, CHAVE_DO_XAI_FALSO)).json()) as Envelope<unknown>;
    expect(codigo(fora)).toBe("transcricao_fora_do_ar");
    const estado = (await (await p.painel("/api/estado")).json()) as Envelope<EstadoPainel>;
    expect(estado.ok && estado.dados.transcricao).toEqual({ fase: "sem_chave" });
  });

  test("a chave sobrevive ao restart, e sem ela no cofre o recurso volta a sem chave", async () => {
    const p = await subir({ conectar: false });
    await comChave(p);
    await p.reiniciar();
    await p.servidor.pronto;
    const depois = (await (await p.painel("/api/estado")).json()) as Envelope<EstadoPainel>;
    expect(depois.ok && depois.dados.transcricao.fase).toBe("com_chave");

    // O chaveiro perdeu a chave com o servidor parado: o boot confere o cofre e volta a sem chave.
    await p.reiniciar(() => void p.bancada.cofre.apagar("transcricao.chave"));
    const eventos = await p.eventosDoPainel();
    await eventos.ate((estado) => estado.transcricao.fase === "sem_chave", "sem chave depois do boot");
  });
});

describe("transcrever um áudio do WhatsApp", () => {

  test("transcreve, apaga o áudio e guarda: a segunda chamada não baixa nem chama o serviço", async () => {
    const p = await subir();
    await comChave(p);
    const primeira = await transcrever(p, ID.audio);
    expect(primeira).toMatchObject({ ok: true, dados: { id: ID.audio, conversa: CLIENTE, aviso: AVISO_DA_TRANSCRICAO, texto: xai?.botoes.texto, cortado: false, idioma: "pt" } });
    expect(downloads(p)).toHaveLength(1);
    expect(downloads(p)[0]?.env.WACLI_READONLY).toBeNull();
    expect(audiosQueSobraram(p)).toEqual([]);

    const pedido = xai?.pedidosAoStt[0];
    expect(pedido).toMatchObject({ modelo: "grok-voice-transcribe-2.0", idioma: "pt-BR", formato: "true", termos: ["Profills"], autorizacao: `Bearer ${CHAVE_DO_XAI_FALSO}` });
    expect(pedido?.campos.at(-1)).toBe("file");
    expect(pedido?.bytesDoArquivo).toBeGreaterThan(0);

    const segunda = await transcrever(p, ID.audio);
    expect(segunda).toEqual(primeira);
    expect(downloads(p)).toHaveLength(1);
    expect(xai?.pedidosAoStt).toHaveLength(1);
  });

  test("o áudio baixado sai da máquina também quando a transcrição falha", async () => {
    const p = await subir();
    await comChave(p);
    if (xai) {
      xai.botoes.statusDoStt = 429;
      xai.botoes.esperaS = 30;
    }
    const falhou = await transcrever(p, ID.audio);
    expect(falhou).toMatchObject({ ok: false, erro: { codigo: "transcricao_fora_do_ar", esperaS: 30 } });
    expect(downloads(p)).toHaveLength(1);
    expect(audiosQueSobraram(p)).toEqual([]);

    // Nada foi guardado: depois que o serviço volta, a transcrição sai.
    if (xai) xai.botoes.statusDoStt = null;
    expect(codigo(await transcrever(p, ID.audio))).toBe("ok");
  });

  test("a chave que o serviço passou a recusar responde transcricao_chave_recusada", async () => {
    const p = await subir();
    await comChave(p);
    if (xai) xai.botoes.statusDoStt = 401;
    expect(codigo(await transcrever(p, ID.audio))).toBe("transcricao_chave_recusada");
    expect(audiosQueSobraram(p)).toEqual([]);
  });

  test("áudio que o WhatsApp não entrega mais e áudio grande demais não vão ao serviço", async () => {
    const p = await subir();
    await comChave(p);
    expect(codigo(await transcrever(p, ID.perdido))).toBe("audio_indisponivel");
    expect(codigo(await transcrever(p, ID.grande))).toBe("audio_grande_demais");
    expect(xai?.pedidosAoStt).toHaveLength(0);
    expect(audiosQueSobraram(p)).toEqual([]);
  });

  test("a leitura do agente leva a transcrição guardada de cada áudio, ou diz como pedir", async () => {
    const p = await subir();
    await comChave(p);
    await transcrever(p, ID.audio);
    const lida = (await (await p.agente("/api/whatsapp/ler", { method: "POST", headers: json, body: JSON.stringify({ args: ["messages", "list", "--chat", CLIENTE] }) })).json()) as Envelope<{
      mensagens: { id: string; audio?: Record<string, unknown> }[];
    }>;
    if (!lida.ok) throw new Error("a leitura recusou");
    const audioDe = (id: string) => lida.dados.mensagens.find((mensagem) => mensagem.id === id)?.audio;
    expect(audioDe(ID.audio)).toEqual({ situacao: "transcrita", texto: xai?.botoes.texto, cortado: false, idioma: "pt", duracaoS: 4 });
    expect(audioDe(ID.outro)).toEqual({ situacao: "pode_pedir", comando: `bun secretaria audio transcrever ${CLIENTE} ${ID.outro}` });
    expect(lida.dados.mensagens.some((mensagem) => mensagem.id === ID.antigo)).toBe(false);
    expect(audioDe(ID.texto)).toBeUndefined();
  });

  test("pelo CLI: audio transcrever devolve a transcrição; sem chave, sai 1 com o passo do painel", async () => {
    const p = await subir();
    const semChave = await rodar(p.bancada.dirDados, ["audio", "transcrever", CLIENTE, ID.audio, "--json"]);
    expect({ codigo: semChave.codigo, erro: semChave.envelope?.erro?.codigo }).toEqual({ codigo: 1, erro: "transcricao_sem_chave" });
    await comChave(p);
    const feita = await rodar(p.bancada.dirDados, ["audio", "transcrever", CLIENTE, ID.audio, "--json"]);
    expect(feita.codigo).toBe(0);
    expect(feita.envelope?.dados).toMatchObject({ id: ID.audio, texto: xai?.botoes.texto });
  });
});
