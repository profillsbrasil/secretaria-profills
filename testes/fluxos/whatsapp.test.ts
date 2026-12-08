import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { caminhosDosDados } from "../../nucleo/ambiente";
import { historico, lerConector } from "../../nucleo/banco";
import type { Conectores } from "../../nucleo/conectores";
import { acoesPossiveis, type EstadoWhatsapp } from "../../nucleo/dominio";
import { esperar, montarBancada, vivo, type Bancada } from "../falsos/bancada";
import { chatDoWacli, contatoDoWacli, mensagemDoWacli, type LeiturasDoWacliFalso, type PassoDoWacliFalso } from "../falsos/wacli";

const TELEFONE = "5511912345678";
const QR_1 = "CANARIO-qr-1-2@AbCdEf,gHiJkL==";
const QR_2 = "CANARIO-qr-2-2@MnOpQr,sTuVwX==";
const CODIGO = "CANARIO-K7QP-2MZX";
const CANARIOS = [QR_1, QR_2, CODIGO];

const PAREAR: readonly PassoDoWacliFalso[] = [
  { emitir: "qr_code", dados: { code: QR_1 } },
  { aguardar: "leu" },
  { parear: { telefone: TELEFONE } },
  { emitir: "connected" },
  { emitir: "progress", dados: { messages_synced: 42 } },
  { aguardar: "sincronizou" },
  { emitir: "idle_exit", dados: { messages_synced: 42 } },
  { sair: 0 },
];
const ESPELHAR: readonly PassoDoWacliFalso[] = [{ emitir: "connected" }, { ficarVivo: true }];

// Cada passo abre processos de verdade; num runner lento de CI os 5 s padrão não bastam.
setDefaultTimeout(30_000);

let bancada: Bancada;

function nova(): Bancada {
  bancada = montarBancada();
  return bancada;
}

afterEach(async () => {
  await bancada.limpar();
  // Depois de `parar()`, nenhum wacli que os conectores abriram segue vivo.
  expect(bancada.chamadas().filter((chamada) => vivo(chamada.pid))).toEqual([]);
  const registro = bancada.linhasDoRegistro.join("\n");
  for (const canario of CANARIOS) expect(registro).not.toContain(canario);
});

function wa(conectores: Conectores): EstadoWhatsapp {
  return conectores.estado().whatsapp;
}

function comandos(b: Bancada, primeiro: string): readonly (readonly string[])[] {
  return b
    .chamadas()
    .map((chamada) => chamada.args.filter((arg) => arg !== "--read-only" && arg !== "--json"))
    .filter((args) => args[0] === primeiro);
}

const sincronizacoes = (b: Bancada) => comandos(b, "sync");
const pareamentos = (b: Bancada) => comandos(b, "auth").filter((args) => args[1] !== "status" && args[1] !== "logout");
const logouts = (b: Bancada) => comandos(b, "auth").filter((args) => args[1] === "logout");

/** Leva um conector desligado até `confirmar_conta`. */
async function parearAteConfirmar(b: Bancada, conectores: Conectores): Promise<void> {
  expect((await conectores.agir("whatsapp", "conectar")).ok).toBe(true);
  await esperar(conectores, (e) => e.whatsapp.fase === "pareando" && e.whatsapp.meio.tipo === "qr", "QR no painel");
  b.celular("leu");
  await esperar(conectores, (e) => e.whatsapp.fase === "sincronizando", "sincronizando");
  b.celular("sincronizou");
  await esperar(conectores, (e) => e.whatsapp.fase === "confirmar_conta", "confirmar a conta");
}

async function conectar(b: Bancada, conectores: Conectores): Promise<void> {
  await parearAteConfirmar(b, conectores);
  expect((await conectores.agir("whatsapp", "confirmar")).ok).toBe(true);
  await esperar(conectores, (e) => e.whatsapp.fase === "conectado" && e.whatsapp.espelho === "ao_vivo", "espelho ao vivo");
}

describe("WhatsApp: fluxo feliz", () => {
  test("pareia por QR, confirma a conta, liga o espelho, testa e desconecta", async () => {
    const b = nova();
    b.roteiro({
      auth: [{ emitir: "qr_code", dados: { code: QR_1 } }, { aguardar: "renovar" }, { emitir: "qr_code", dados: { code: QR_2 } }, ...PAREAR.slice(1)],
      sync: ESPELHAR,
    });
    const conectores = b.ligar();
    await conectores.pronto;
    expect(wa(conectores)).toEqual({ fase: "desconectado" });

    const pedido = await conectores.agir("whatsapp", "conectar");
    expect(pedido.ok && pedido.dados.estado.fase).toBe("pareando");

    const comQr = await esperar(conectores, (e) => e.whatsapp.fase === "pareando" && e.whatsapp.meio.tipo === "qr", "primeiro QR");
    expect(comQr.whatsapp).toMatchObject({ meio: { tipo: "qr", qr: QR_1 } });
    b.celular("renovar");
    // QR novo substitui o anterior: o retrato só carrega o último.
    const renovado = await esperar(
      conectores,
      (e) => e.whatsapp.fase === "pareando" && e.whatsapp.meio.tipo === "qr" && e.whatsapp.meio.qr === QR_2,
      "QR renovado",
    );
    expect(JSON.stringify(renovado)).not.toContain(QR_1);

    b.celular("leu");
    const sincronizando = await esperar(conectores, (e) => e.whatsapp.fase === "sincronizando" && e.whatsapp.mensagens === 42, "progresso");
    expect(acoesPossiveis(sincronizando.whatsapp)).toEqual(["cancelar"]);

    b.celular("sincronizou");
    const confirmar = await esperar(conectores, (e) => e.whatsapp.fase === "confirmar_conta", "confirmar a conta");
    expect<unknown>(confirmar.whatsapp).toEqual({ fase: "confirmar_conta", conta: { telefone: `+${TELEFONE}` } });
    // A coleta só liga depois do "sim": até aqui nenhum `sync` rodou e nada foi gravado como conectado.
    expect(sincronizacoes(b)).toEqual([]);
    expect(lerConector(b.banco, "whatsapp")).toEqual({ fase: "desconectado" });

    const sim = await conectores.agir("whatsapp", "confirmar");
    expect(sim.ok && sim.dados.estado.fase).toBe("conectado");
    await esperar(conectores, (e) => e.whatsapp.fase === "conectado" && e.whatsapp.espelho === "ao_vivo", "espelho ao vivo");

    expect(pareamentos(b)).toEqual([["auth", "--events", "--history-days", "90"]]);
    expect(sincronizacoes(b)).toEqual([["sync", "--follow", "--events", "--presence-mode", "quiet", "--max-reconnect", "0"]]);
    const store = caminhosDosDados(b.ambiente).storeDoWacli;
    for (const chamada of b.chamadas()) {
      expect(chamada.store).toBe(store);
      expect(chamada.env.WACLI_SYNC_MAX_DB_SIZE).toBe("2GB");
    }
    expect(lerConector(b.banco, "whatsapp")).toMatchObject({ fase: "conectado", conta: { telefone: `+${TELEFONE}` } });

    const teste = await conectores.agir("whatsapp", "testar");
    expect(teste.ok && teste.dados.estado).toMatchObject({ fase: "conectado", espelho: "ao_vivo" });
    expect(sincronizacoes(b)).toHaveLength(1);

    const fim = await conectores.agir("whatsapp", "desconectar");
    expect(fim.ok && fim.dados.estado).toEqual({ fase: "desconectado" });
    expect(logouts(b)).toHaveLength(1);
    expect(existsSync(store)).toBe(false);
    expect(lerConector(b.banco, "whatsapp")).toEqual({ fase: "desconectado" });
    expect(b.chamadas().filter((chamada) => vivo(chamada.pid))).toEqual([]);

    // Sondagens e leituras nunca escrevem: todas levaram `--read-only --json`.
    for (const chamada of b.chamadas()) {
      const escreve = ["auth --events", "sync --follow", "auth logout"].some((inicio) => chamada.args.join(" ").startsWith(inicio));
      if (!escreve) expect(chamada.args.slice(0, 2)).toEqual(["--read-only", "--json"]);
    }
    const tudo = b.textoDaPastaDeDados();
    for (const canario of CANARIOS) expect(tudo).not.toContain(canario);
    expect(historico(b.banco, "whatsapp", 10).map((evento) => evento.tipo)).toEqual(["desconectado", "conectado", "conectado"]);
  });
});

describe("WhatsApp: problemas", () => {

  test("o teto do banco para o espelho e pede atenção", async () => {
    const b = nova();
    const erro = { message: "sync storage limit reached: database size is 2147483649, limit is 2147483648" };
    b.roteiro({ auth: PAREAR, sync: [{ emitir: "connected" }, { aguardar: "encher" }, { emitir: "error", dados: erro }, { sair: 1 }] });
    const conectores = b.ligar();
    await conectores.pronto;
    await conectar(b, conectores);
    b.celular("encher");
    const atencao = await esperar(conectores, (e) => e.whatsapp.fase === "atencao", "atenção");
    expect(atencao.whatsapp).toMatchObject({ problema: { codigo: "whatsapp_limite_do_banco" } });
    expect(sincronizacoes(b)).toHaveLength(1);
  });

  test("sem o binário, o conector pede atenção no boot e ao conectar", async () => {
    bancada = montarBancada();
    const semBinario = { ...bancada.ambiente, wacli: [join(bancada.dirFalso, "wacli-que-nao-existe")] };
    const { criarConectores } = await import("../../nucleo/conectores");
    const conectores = criarConectores(semBinario, bancada.banco, bancada.cofre, { registro: bancada.registro });
    try {
      await conectores.pronto;
      expect(wa(conectores)).toMatchObject({ fase: "atencao", problema: { codigo: "whatsapp_binario_ausente" } });
      expect(acoesPossiveis(wa(conectores))).toEqual(["testar"]);
      const teste = await conectores.agir("whatsapp", "testar");
      expect(teste).toMatchObject({ ok: false, erro: { codigo: "whatsapp_binario_ausente" } });
    } finally {
      await conectores.parar();
    }
  });
});

describe("WhatsApp: leituras do servidor, em tipos de domínio", () => {
  const CLIENTE = "5511900000001@s.whatsapp.net";
  const OUTRO = "5511900000002@s.whatsapp.net";
  const LID = "198765432109876@lid";
  const em = (segundos: number) => `2026-11-13T12:00:${String(segundos).padStart(2, "0")}Z`;
  const LEITURAS: LeiturasDoWacliFalso = {
    chats: [
      chatDoWacli({ jid: CLIENTE, name: "Cliente Canário", last_message_ts: em(30), unread: true, unread_count: 2 }),
      chatDoWacli({ jid: OUTRO, name: "Outro Canário", last_message_ts: em(20) }),
      chatDoWacli({ jid: "120363000000000001@g.us", kind: "group", name: "Equipe", last_message_ts: em(10), unread: true, unread_count: 1 }),
    ],
    mensagens: [1, 2, 3, 4].map((n) => mensagemDoWacli({ ChatJID: CLIENTE, MsgID: `3EB0CANARIO00${n}`, Timestamp: em(n), Text: `mensagem ${n}`, FromMe: n % 2 === 0 })),
    contatos: [contatoDoWacli({ jid: CLIENTE, phone: "5511900000001", name: "Cliente Canário" })],
    identidades: [
      { input: LID, jid: CLIENTE, phone: "5511900000001", lid: LID, resolved: true },
      { input: "+5511900000002", jid: OUTRO, phone: "5511900000002", resolved: false },
    ],
  };

  async function ligar(leituras: LeiturasDoWacliFalso = LEITURAS) {
    const b = nova();
    b.roteiro({ auth: [], sync: [], leituras });
    const conectores = b.ligar();
    await conectores.pronto;
    return { b, conectores };
  }

  test("resolverIdentidades: o par de cada entrada, sempre com --read-only --json e -- antes das entradas", async () => {
    const { b, conectores } = await ligar();
    const pares = await conectores.resolverIdentidades([LID, "+5511900000002", "198765432109877@lid"]);
    expect<unknown>(pares).toEqual({
      ok: true,
      dados: [
        { entrada: LID, telefone: "+5511900000001", lid: LID, resolvido: true },
        { entrada: "+5511900000002", telefone: "+5511900000002", lid: null, resolvido: false },
        { entrada: "198765432109877@lid", telefone: null, lid: null, resolvido: false },
      ],
    });
    expect(b.chamadas().at(-1)).toMatchObject({
      args: ["--read-only", "--json", "contacts", "resolve", "--", LID, "+5511900000002", "198765432109877@lid"],
      env: { WACLI_READONLY: "1" },
    });
  });

  test("resposta fora do formato é whatsapp_resposta_inesperada em todas as leituras do servidor", async () => {
    const lixo: LeiturasDoWacliFalso = {
      respostaCrua: { "chats list": { x: 1 }, "messages list": { messages: 5 }, "contacts resolve": [{ resolved: "sim" }], "messages show": { MsgID: 1 } },
    };
    const { conectores } = await ligar(lixo);
    const recusas = [
      await conectores.listarConversas(),
      await conectores.ultimasMensagens(CLIENTE),
      await conectores.resolverIdentidades([LID]),
      await conectores.lerMensagem(CLIENTE, "3EB0CANARIO002"),
    ];
    for (const recusa of recusas) expect(recusa).toMatchObject({ ok: false, erro: { codigo: "whatsapp_resposta_inesperada" } });
  });
});
