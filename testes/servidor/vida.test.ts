import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { caminhosDosDados } from "../../nucleo/ambiente";
import { instante, montarEstadoPainel, type EstadoPainel, type RetratoDosConectores } from "../../nucleo/dominio";
import { definirBackendDoCofre } from "../../nucleo/banco";
import { type Cofre } from "../../nucleo/cofre";
import { acharServidor } from "../../nucleo/cli/cliente";
import {
  INTERVALO_MINIMO_MS,
  VERSAO_DO_NUCLEO,
  criarPublicador,
  iniciarServidor,
  lerArquivoDoServidor,
  type Relogio,
  type ServidorRodando,
} from "../../nucleo/servidor";
import { montarBancada } from "../falsos/bancada";
import { type Palco } from "./palco";

setDefaultTimeout(30_000);

let palco: Palco | null = null;

afterEach(async () => {
  await palco?.limpar();
  palco = null;
});

function relogioDeMentira(): Relogio & { andar(ms: number): void } {
  let agora = 1_000;
  const tarefas = new Set<{ quando: number; tarefa: () => void }>();
  return {
    agora: () => agora,
    depois(ms, tarefa) {
      const item = { quando: agora + ms, tarefa };
      tarefas.add(item);
      return () => tarefas.delete(item);
    },
    andar(ms) {
      agora += ms;
      for (const item of [...tarefas].sort((a, b) => a.quando - b.quando)) {
        if (item.quando > agora) continue;
        tarefas.delete(item);
        item.tarefa();
      }
    },
  };
}

describe("SSE", () => {
  test("rajada de mudanças vira no máximo um evento a cada 150 ms, com o estado mais novo", async () => {
    const relogio = relogioDeMentira();
    const estados: RetratoDosConectores = { whatsapp: { fase: "desconectado" }, crm: { fase: "desconectado" }, email: { pulado: false, contas: [] } };
    let mensagens = 0;
    const retrato = (): EstadoPainel =>
      montarEstadoPainel(
        { id: "i", versaoNucleo: "0", criadaEm: instante(new Date(0)) },
        {
          ...estados,
          whatsapp: { fase: "sincronizando", mensagens, desde: instante(new Date(0)), expiraEm: instante(new Date(1)) },
        },
      );
    const publicador = criarPublicador(retrato, relogio);
    const leitor = publicador.assinar("painel").getReader();
    const lidos: string[] = [];
    const lendo = (async () => {
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) return;
        lidos.push(new TextDecoder().decode(value));
      }
    })();
    const eventos = async () => {
      await Bun.sleep(0);
      return lidos.filter((texto) => texto.startsWith("event: estado"));
    };

    expect(await eventos()).toHaveLength(1);
    relogio.andar(INTERVALO_MINIMO_MS);
    for (let i = 1; i <= 20; i += 1) {
      mensagens = i;
      publicador.mudou();
      relogio.andar(5);
    }
    // A primeira mudança sai na hora; as outras 19 esperam a janela e saem juntas, com o valor final.
    expect(await eventos()).toHaveLength(2);
    relogio.andar(INTERVALO_MINIMO_MS);
    const depois = await eventos();
    expect(depois).toHaveLength(3);
    expect(depois.at(-1)).toContain('"mensagens":20');

    publicador.fechar();
    await lendo;
  });
});

describe("chamar as abas do painel", () => {
  const retrato = (): EstadoPainel =>
    montarEstadoPainel({ id: "i", versaoNucleo: "0", criadaEm: instante(new Date(0)) }, { whatsapp: { fase: "desconectado" }, crm: { fase: "desconectado" }, email: { pulado: false, contas: [] } });

  function ler(fluxo: ReadableStream<Uint8Array>) {
    const leitor = fluxo.getReader();
    const lidos: string[] = [];
    void (async () => {
      for (;;) {
        const { value, done } = await leitor.read().catch(() => ({ value: undefined, done: true as const }));
        if (done) return;
        lidos.push(new TextDecoder().decode(value));
      }
    })();
    return { leitor, chamadas: async () => (await Bun.sleep(0), lidos.filter((texto) => texto.startsWith("event: chamar"))) };
  }

  test("conta e chama só as abas do painel: o canal do agente não é aba", async () => {
    const publicador = criarPublicador(retrato, relogioDeMentira());
    const abas = [ler(publicador.assinar("painel")), ler(publicador.assinar("painel"))];
    const agente = ler(publicador.assinar("agente"));
    expect(publicador.chamarPaineis()).toBe(2);
    for (const aba of abas) expect(await aba.chamadas()).toEqual(["event: chamar\ndata: {}\n\n"]);
    expect(await agente.chamadas()).toEqual([]);
    publicador.fechar();
  });

  test("sem aba, ou com o publicador fechado, ninguém é chamado", () => {
    const publicador = criarPublicador(retrato, relogioDeMentira());
    expect(publicador.chamarPaineis()).toBe(0);
    ler(publicador.assinar("painel"));
    publicador.fechar();
    expect(publicador.chamarPaineis()).toBe(0);
  });
});

describe("vida do servidor", () => {

  test("outra Secretária na porta preferida: este servidor pega outra porta e o Bearer dele nunca vai à outra", async () => {
    const autorizacoesNaOutra: string[] = [];
    // A outra sobe com as opções com que a Secretária antiga subia, sem `reusePort`.
    const outra = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      development: false,
      fetch(pedido) {
        const autorizacao = pedido.headers.get("authorization");
        if (autorizacao !== null) autorizacoesNaOutra.push(autorizacao);
        return Response.json({ v: 1, ok: true, dados: { app: "secretaria-profills", versaoNucleo: VERSAO_DO_NUCLEO, idInstalacao: "outra-pasta" } });
      },
    });
    const bancada = montarBancada({ porta: outra.port });
    definirBackendDoCofre(bancada.banco, "arquivo");
    bancada.banco.fechar();
    let servidor: ServidorRodando | null = null;
    try {
      servidor = await iniciarServidor(bancada.ambiente);
      expect(servidor.porta).not.toBe(outra.port);
      expect(lerArquivoDoServidor(caminhosDosDados(bancada.ambiente).servidor)?.origem).toBe(`http://127.0.0.1:${servidor.porta}`);
      const respostas: boolean[] = [];
      for (let i = 0; i < 20; i++) {
        const achado = await acharServidor(bancada.ambiente);
        respostas.push(achado.ok && (await achado.dados.pedir("GET", "/api/estado")).ok);
      }
      expect(respostas).toEqual(Array.from({ length: 20 }, () => true));
      expect(autorizacoesNaOutra).toEqual([]);
    } finally {
      await servidor?.parar();
      await outra.stop(true);
      await bancada.limpar();
    }
  });

  test("cofre que não responde no boot vira CofreIndisponivel no prazo, e o banco fica livre", async () => {
    const bancada = montarBancada({ porta: 0 });
    definirBackendDoCofre(bancada.banco, "arquivo");
    bancada.banco.fechar();
    const caminhos = caminhosDosDados(bancada.ambiente);
    const mudo: Cofre = { backend: "sistema", ler: () => new Promise(() => {}), gravar: () => new Promise(() => {}), apagar: () => new Promise(() => {}) };
    let subiu: ServidorRodando | null = null;
    let erro: unknown = null;
    try {
      try {
        subiu = await iniciarServidor(bancada.ambiente, { abrirCofre: () => mudo, prazoDoCofreMs: 200 });
      } catch (e) {
        erro = e;
      }
      expect({ subiu: subiu !== null, erro: (erro as Error | null)?.name }).toEqual({ subiu: false, erro: "CofreIndisponivel" });
      expect(existsSync(caminhos.pid)).toBe(false);
      expect(existsSync(caminhos.servidor)).toBe(false);
      // O banco ficou livre: o próximo boot, com o cofre de volta, sobe.
      subiu = await iniciarServidor(bancada.ambiente);
      expect(subiu.origem).toMatch(/^http:/);
    } finally {
      await subiu?.parar();
      await bancada.limpar();
    }
  }, 10_000);
});
