import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { listarTarefas } from "../../nucleo/banco";
import { COMANDOS } from "../../nucleo/cli/comandos";
import { Segredo } from "../../nucleo/cofre";
import type { Conectores, ResultadoDaFonte, Sincronizacao } from "../../nucleo/conectores";
import { criarLeitor, type LeitorDoCrm } from "../../nucleo/conectores/crm/leitura";
import { diaEm } from "../../nucleo/dominio";
import { montarMeuDia } from "../../nucleo/tarefas";
import { montarBancada, type Bancada } from "../falsos/bancada";
import { iniciarCrmFalso, propostaFalsa, type CrmFalso } from "../falsos/crm";

/**
 * Um cadastro antigo do CRM pode vir com um campo obrigatório vazio. O item fica de fora e é contado;
 * os outros itens da lista chegam ao vendedor. O texto do item descartado não sai em lugar nenhum.
 */

setDefaultTimeout(30_000);

let crm: CrmFalso;
let bancada: Bancada | null = null;

afterEach(async () => {
  await bancada?.limpar();
  bancada = null;
  await crm.parar();
});

function leitorDireto(): LeitorDoCrm {
  crm = iniciarCrmFalso();
  return criarLeitor(
    crm.recurso,
    { token: async () => Segredo.de(crm.emitirAcesso()), origemDasTelas: async () => crm.origem, recusado: () => {}, vencido: () => {} },
    new AbortController().signal,
  );
}

describe("leitura: formato desconhecido continua crm_resposta_inesperada", () => {

  test("lista ausente, `mais` com tipo errado e corpo que não é objeto", async () => {
    const leitor = leitorDireto();
    for (const corpo of [{ mais: false }, { compromissos: [], mais: "não" }, [1, 2], "texto", { compromissos: "lista", mais: false }]) {
      crm.botoes.respostasCruas.set("minha_agenda", corpo);
      const lida = await leitor.ler("minha_agenda", {});
      expect(!lida.ok && lida.erro.codigo).toBe("crm_resposta_inesperada");
    }
  });
});

async function ligado(): Promise<Conectores> {
  crm = iniciarCrmFalso({ agora: () => Date.parse(bancada?.ambiente.agora() ?? new Date().toISOString()) });
  bancada = montarBancada({ crmRecurso: crm.recurso, crmClientId: crm.clientId, porta: 47_118 });
  const conectores = bancada.ligar();
  await conectores.pronto;
  const pedido = await conectores.agir("crm", "conectar");
  if (!pedido.ok || pedido.dados.urlAutorizacao === null) throw new Error("conectar não devolveu a URL");
  const retorno = await conectores.retornoDoCrm(await crm.autorizar(pedido.dados.urlAutorizacao));
  expect(retorno.ok && retorno.dados.fase).toBe("conectado");
  return conectores;
}

function fonte(rodada: Sincronizacao, nome: ResultadoDaFonte["fonte"]): ResultadoDaFonte {
  const achada = rodada.fontes.find((f) => f.fonte === nome);
  if (achada === undefined) throw new Error(`sem a fonte ${nome}`);
  return achada;
}

describe("sincronização e Meu dia: a contagem chega a quem mostra", () => {
  test("um item ruim em cada fonte do CRM: as fontes leem, contam e o Meu dia mostra os outros", async () => {
    const conectores = await ligado();
    const hoje = crm.dia();
    crm.dados.compromissos.push({ id: 590, titulo: null, inicio: `${hoje}T11:00:00-03:00`, fim: null, tipo: "client", cliente: null });
    crm.dados.propostas.push({ ...propostaFalsa(7050, "enviada", crm.dia(-4)), cliente: { id: 9050, nome: null } });
    crm.dados.carteira.push({ id: 8050, nome: null, cidade: null, uf: null, ultimo_atendimento_em: null });

    const rodada = await conectores.sincronizar();
    expect(fonte(rodada, "agenda")).toMatchObject({ situacao: "leu", itens: 2, foraPorCadastroIncompleto: 1 });
    expect(fonte(rodada, "propostas")).toMatchObject({ situacao: "leu", itens: 5, foraPorCadastroIncompleto: 1 });
    expect(fonte(rodada, "carteira")).toMatchObject({ situacao: "leu", itens: 3, foraPorCadastroIncompleto: 1 });

    const agora = bancada!.ambiente.agora();
    const dia = montarMeuDia(listarTarefas(bancada!.banco, "aberta"), conectores.estado(), agora, diaEm(agora), conectores.leiturasDoCrm());
    expect(dia.compromissos_de_hoje).toMatchObject({ fora_por_cadastro_incompleto: 1 });
    expect(dia.compromissos_de_hoje.itens).toHaveLength(2);
    expect(dia.propostas_abertas).toMatchObject({ fora_por_cadastro_incompleto: 1 });
    expect(dia.propostas_abertas.itens).toHaveLength(5);
    expect(dia.clientes_sem_atendimento).toMatchObject({ fora_por_cadastro_incompleto: 1 });

    const texto = (nome: string, dados: unknown) => (COMANDOS.find((comando) => comando.nome === nome)?.descrever as (dados: unknown) => string)(dados);
    expect(texto("sincronizar", rodada)).toContain("agenda: leu 2. 1 item do CRM ficou de fora por cadastro incompleto. Corrija o cadastro no CRM.");
    expect(texto("meu-dia", dia)).toContain("Propostas abertas (5, lido em");
    expect(texto("meu-dia", dia)).toContain(", 1 fora por cadastro incompleto no CRM):");
    expect(dia.compromissos_de_hoje.itens.map((c) => c.id)).not.toContain(590);
  });

  test("proposta ruim no fim da página: a próxima começa depois dela e ela conta uma vez", async () => {
    const conectores = await ligado();
    crm.dados.propostas.splice(0, crm.dados.propostas.length, ...Array.from({ length: 60 }, (_, i) => propostaFalsa(7200 + i, "enviada", crm.dia(-2))));
    // Ordem decrescente de id: a página 1 vai de 7259 a 7210, e 7210 é a última.
    const ultima = crm.dados.propostas.find((p) => p.id === 7210);
    if (ultima === undefined) throw new Error("sem a proposta 7210");
    ultima.codigo = null;
    const rodada = await conectores.sincronizar();
    expect(fonte(rodada, "propostas")).toMatchObject({ situacao: "leu", itens: 59, foraPorCadastroIncompleto: 1, cortado: false });
    const antes = crm.registro().chamadasDeFerramenta.filter((c) => c.nome === "listar_propostas").map((c) => c.argumentos.antes);
    expect(antes).toEqual([undefined, 7210]);
  });
});
