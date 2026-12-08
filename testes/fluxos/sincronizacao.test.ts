import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Conectores, ResultadoDaFonte, Sincronizacao } from "../../nucleo/conectores";
import { diaEm } from "../../nucleo/dominio";
import { montarBancada, type Bancada } from "../falsos/bancada";
import { iniciarCrmFalso, type CrmFalso } from "../falsos/crm";

setDefaultTimeout(30_000);

let bancada: Bancada;
let crm: CrmFalso;

function nova(opcoes: { readonly semClientId?: boolean } = {}): Bancada {
  crm = iniciarCrmFalso({ agora: () => Date.parse(bancada.ambiente.agora()) });
  bancada = montarBancada({ crmRecurso: crm.recurso, crmClientId: opcoes.semClientId ? null : crm.clientId, porta: 47_116 });
  return bancada;
}

afterEach(async () => {
  await bancada.limpar();
  await crm.parar();
});

async function conectar(conectores: Conectores): Promise<void> {
  const pedido = await conectores.agir("crm", "conectar");
  if (!pedido.ok || pedido.dados.urlAutorizacao === null) throw new Error(`conectar não devolveu URL: ${JSON.stringify(pedido)}`);
  const retorno = await conectores.retornoDoCrm(await crm.autorizar(pedido.dados.urlAutorizacao));
  expect(retorno.ok && retorno.dados.fase).toBe("conectado");
}

async function ligado(): Promise<Conectores> {
  const conectores = nova().ligar();
  await conectores.pronto;
  await conectar(conectores);
  return conectores;
}

function situacoes(rodada: Sincronizacao): Record<string, string> {
  return Object.fromEntries(rodada.fontes.map((fonte) => [fonte.fonte, fonte.situacao]));
}

function fonte(rodada: Sincronizacao, nome: ResultadoDaFonte["fonte"]): ResultadoDaFonte {
  const achada = rodada.fontes.find((f) => f.fonte === nome);
  if (achada === undefined) throw new Error(`sem a fonte ${nome}`);
  return achada;
}

const nomesChamados = () => crm.registro().chamadasDeFerramenta.map((c) => c.nome);

describe("sincronização sob demanda", () => {
  test("lê as fontes do CRM, guarda no cache e diz quantos itens cada uma trouxe", async () => {
    const conectores = await ligado();
    expect(conectores.leiturasDoCrm()).toEqual({ agenda: null, propostas: null, carteira: null });

    const rodada = await conectores.sincronizar();
    expect(rodada.jaEmAndamento).toBe(false);
    expect(rodada.fontes.map((f) => (f.situacao === "leu" ? [f.fonte, f.itens, f.cortado] : [f.fonte, f.situacao]))).toEqual([
      ["agenda", 2, false],
      ["propostas", 5, false],
      ["carteira", 3, false],
      ["conversas", "pulada"],
      ["email", "pulada"],
    ]);
    const leituras = conectores.leiturasDoCrm();
    expect(leituras.agenda?.dia).toBe(diaEm(bancada.ambiente.agora()));
    expect(leituras.carteira?.semAtendimentoHaDias).toBe(30);
    expect(leituras.propostas?.itens.map((p) => [p.id, p.link])).toEqual([
      [7005, `${crm.origem}/propostas/7005`],
      [7004, `${crm.origem}/propostas/7004`],
      [7003, `${crm.origem}/propostas/7003`],
      [7002, `${crm.origem}/propostas/7002`],
      [7001, `${crm.origem}/propostas/7001`],
    ]);
    expect(nomesChamados().filter((n) => n === "ver_proposta")).toHaveLength(5);

    // O link de uma versão não muda: a segunda rodada não pede `ver_proposta` de novo.
    await conectores.sincronizar();
    expect(nomesChamados().filter((n) => n === "ver_proposta")).toHaveLength(5);
  });

  test("duas sincronizações ao mesmo tempo: a segunda recebe a que está rodando", async () => {
    const conectores = await ligado();
    let soltar: () => void = () => {};
    crm.botoes.segurar = new Promise<void>((resolver) => (soltar = resolver));
    const chegou = new Promise<void>((resolver) => (crm.botoes.aoChamar = () => resolver()));
    const primeira = conectores.sincronizar();
    await chegou;
    const segunda = conectores.sincronizar();
    const comOMesmoCorte = conectores.sincronizar({ semAtendimentoHaDias: 30 });
    crm.botoes.segurar = null;
    soltar();
    const [a, b, c] = await Promise.all([primeira, segunda, comOMesmoCorte]);
    expect([b.id, c.id]).toEqual([a.id, a.id]);
    expect([a.jaEmAndamento, b.jaEmAndamento, c.jaEmAndamento]).toEqual([false, true, true]);
    expect(b.fontes).toEqual(a.fontes);
    expect(nomesChamados().filter((n) => n === "minha_agenda")).toHaveLength(1);
  });

  test("outro corte no meio de uma rodada: a carteira é lida de novo com o corte pedido", async () => {
    const conectores = await ligado();
    let soltar: () => void = () => {};
    crm.botoes.segurar = new Promise<void>((resolver) => (soltar = resolver));
    const chegou = new Promise<void>((resolver) => (crm.botoes.aoChamar = () => resolver()));
    const primeira = conectores.sincronizar();
    await chegou;
    const comOutroCorte = conectores.sincronizar({ semAtendimentoHaDias: 60 });
    crm.botoes.segurar = null;
    soltar();
    const [a, b] = await Promise.all([primeira, comOutroCorte]);

    expect(b.id).not.toBe(a.id);
    expect([a.jaEmAndamento, b.jaEmAndamento]).toEqual([false, false]);
    expect(situacoes(b)).toEqual({ agenda: "leu", propostas: "leu", carteira: "leu", conversas: "pulada", email: "pulada" });
    const cortes = crm.registro().chamadasDeFerramenta.filter((ch) => ch.nome === "minha_carteira").map((ch) => ch.argumentos.sem_atendimento_ha_dias);
    expect(cortes).toEqual([30, 60]);
    const carteira = conectores.leiturasDoCrm().carteira;
    expect(carteira?.semAtendimentoHaDias).toBe(60);
    expect(carteira?.itens.map((cliente) => cliente.id)).toEqual([8001, 8003]);
  });

  test("outro corte no meio de uma rodada que bateu no limite: não chama o CRM de novo antes da espera", async () => {
    const conectores = await ligado();
    crm.botoes.chamadasAntesDoLimite = 1;
    crm.botoes.limiteHttpS = 30;
    let soltar: () => void = () => {};
    crm.botoes.segurar = new Promise<void>((resolver) => (soltar = resolver));
    const chegou = new Promise<void>((resolver) => (crm.botoes.aoChamar = () => resolver()));
    const primeira = conectores.sincronizar();
    await chegou;
    const comOutroCorte = conectores.sincronizar({ semAtendimentoHaDias: 60 });
    crm.botoes.segurar = null;
    soltar();
    const [a, b] = await Promise.all([primeira, comOutroCorte]);

    expect(b.id).toBe(a.id);
    expect(b.jaEmAndamento).toBe(true);
    expect(fonte(b, "carteira")).toMatchObject({ situacao: "pulada", motivo: "crm_limite_de_chamadas", erro: { esperaS: 30 } });
    expect(nomesChamados()).toEqual(["minha_agenda", "listar_propostas"]);
    expect(conectores.leiturasDoCrm().carteira).toBeNull();
  });
});

describe("sincronização automática ao conectar", () => {
  test("o registro que falha ao escrever não deixa promessa rejeitada sem tratamento: a falha vai para o registro de erro", async () => {
    nova();
    const erros: string[] = [];
    const registro = {
      info(evento: string) {
        if (evento === "sincronizacao.automatica") throw new Error("disco cheio");
      },
      aviso() {},
      erro(evento: string) {
        erros.push(evento);
      },
    };
    const rejeitadas: unknown[] = [];
    const ouvir = (motivo: unknown) => rejeitadas.push(motivo);
    process.on("unhandledRejection", ouvir);
    try {
      const conectores = bancada.ligar({ registro, sincronizacaoAutomatica: true });
      await conectores.pronto;
      await conectar(conectores);
      for (let vez = 0; vez < 100 && rejeitadas.length === 0 && !erros.includes("sincronizacao.automatica_falhou"); vez += 1) await Bun.sleep(10);
      expect(rejeitadas).toEqual([]);
      expect(erros).toContain("sincronizacao.automatica_falhou");
    } finally {
      process.off("unhandledRejection", ouvir);
    }
  });
});

describe("reler só a agenda", () => {
  const MINUTO = 60_000;

  test("lê só a agenda e grava, sem contar como rodada: a próxima rodada ao abrir o painel não fica segurada", async () => {
    const conectores = await ligado();
    await conectores.sincronizar();
    bancada.avancar(31 * MINUTO);
    const antes = crm.registro().chamadasDeFerramenta.length;

    const lida = await conectores.relerAgenda();
    if (lida.situacao !== "leu") throw new Error(`a releitura não leu: ${JSON.stringify(lida)}`);
    expect(lida.itens).toBe(2);
    expect(nomesChamados().slice(antes)).toEqual(["minha_agenda"]);
    expect(conectores.leiturasDoCrm().agenda?.lidoEm).toBe(lida.lidoEm);
    expect(await conectores.sincronizarAoAbrirOPainel()).toEqual({ dispara: true, motivo: "leitura_velha", fonte: "propostas" });
  });

  test("espera a rodada em voo acabar e lê depois dela, em vez de ao lado", async () => {
    const conectores = await ligado();
    const antes = crm.registro().chamadasDeFerramenta.length;
    let soltar: () => void = () => {};
    crm.botoes.segurar = new Promise<void>((resolver) => (soltar = resolver));
    const chegou = new Promise<string>((resolver) => (crm.botoes.aoChamar = resolver));
    const rodada = conectores.sincronizar();
    expect(await chegou).toBe("minha_agenda");
    const releitura = conectores.relerAgenda();
    crm.botoes.aoChamar = null;
    crm.botoes.segurar = null;
    soltar();
    await rodada;
    expect((await releitura).situacao).toBe("leu");
    const nomes = nomesChamados().slice(antes);
    expect(nomes.filter((nome) => nome === "minha_agenda")).toHaveLength(2);
    expect(nomes.at(-1)).toBe("minha_agenda");
    expect(nomes.indexOf("minha_agenda", 1)).toBe(nomes.length - 1);
  });

  test("com o CRM fora de conectado, pula sem chamar o MCP", async () => {
    const conectores = nova().ligar();
    await conectores.pronto;
    const antes = crm.registro().chamadasAoMcp;
    expect(await conectores.relerAgenda()).toEqual({ fonte: "agenda", situacao: "pulada", motivo: "crm_desconectado" });
    expect(crm.registro().chamadasAoMcp).toBe(antes);
  });

  test("respeita a espera que o CRM pediu, e a espera que ela leva segura a rodada ao abrir o painel", async () => {
    const conectores = await ligado();
    await conectores.sincronizar();
    crm.botoes.limiteHttpS = 3_600;
    expect(await conectores.relerAgenda()).toMatchObject({ fonte: "agenda", situacao: "falhou", erro: { codigo: "crm_limite_de_chamadas" } });
    const antes = crm.registro().chamadasDeFerramenta.length;
    expect(await conectores.relerAgenda()).toEqual({ fonte: "agenda", situacao: "pulada", motivo: "crm_limite_de_chamadas" });
    bancada.avancar(31 * MINUTO);
    expect(await conectores.sincronizarAoAbrirOPainel()).toEqual({ dispara: false, motivo: "crm_pediu_espera" });
    expect(crm.registro().chamadasDeFerramenta.length).toBe(antes);
  });

  test("a leitura que falha guarda a agenda anterior", async () => {
    const conectores = await ligado();
    await conectores.sincronizar();
    const anterior = conectores.leiturasDoCrm().agenda;
    bancada.avancar(MINUTO);
    crm.botoes.ferramentasForaDoAr.add("minha_agenda");
    expect(await conectores.relerAgenda()).toMatchObject({ fonte: "agenda", situacao: "falhou", erro: { codigo: "crm_fora_do_ar" } });
    expect(conectores.leiturasDoCrm().agenda).toEqual(anterior);
  });
});
