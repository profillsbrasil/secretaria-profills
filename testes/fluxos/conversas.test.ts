import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { listarVinculos } from "../../nucleo/banco";
import type { Conectores, ResultadoDaFonte, Sincronizacao } from "../../nucleo/conectores";
import { CONSULTAS_DE_NUMERO_POR_RODADA } from "../../nucleo/conectores/sincronizacao";
import { montarBancada, type Bancada } from "../falsos/bancada";
import { conectarWhatsapp } from "../falsos/conectar";
import { ALVO, CANARIO, LID, TEL, antes, cadastrarClientes, cenario, jid, msg } from "../falsos/conversas";
import { iniciarCrmFalso, type CrmFalso } from "../falsos/crm";
import { chatDoWacli, type ChatDoWacli, type LeiturasDoWacliFalso, type MensagemDoWacli } from "../falsos/wacli";

setDefaultTimeout(30_000);

let bancada: Bancada;
let crm: CrmFalso;

function nova(): Bancada {
  crm = iniciarCrmFalso({ agora: () => Date.parse(bancada.ambiente.agora()) });
  bancada = montarBancada({ crmRecurso: crm.recurso, crmClientId: crm.clientId, porta: 47_117 });
  bancada.avancar(Date.parse(ALVO) - Date.now());
  return bancada;
}

afterEach(async () => {
  await bancada.limpar();
  await crm.parar();
});

async function ligado(leituras: LeiturasDoWacliFalso = cenario()): Promise<Conectores> {
  const conectores = nova().ligar();
  cadastrarClientes(crm);
  await conectores.pronto;
  const pedido = await conectores.agir("crm", "conectar");
  if (!pedido.ok || pedido.dados.urlAutorizacao === null) throw new Error("o CRM não devolveu a URL de login");
  await conectores.retornoDoCrm(await crm.autorizar(pedido.dados.urlAutorizacao));
  await conectarWhatsapp(bancada, conectores, leituras);
  return conectores;
}

function daFonte(rodada: Sincronizacao): ResultadoDaFonte {
  const fonte = rodada.fontes.find((f) => f.fonte === "conversas");
  if (fonte === undefined) throw new Error("a rodada não trouxe a fonte conversas");
  return fonte;
}

const consultasAoCrm = () => crm.registro().chamadasDeFerramenta.filter((c) => c.nome === "buscar_clientes").map((c) => String(c.argumentos.q));
const estados = () => Object.fromEntries([...listarVinculos(bancada.banco, "whatsapp")].map(([chave, v]) => [chave, v.estado]));

describe("limite de consultas por rodada", () => {
  function muitas(total: number): LeiturasDoWacliFalso {
    const chats: ChatDoWacli[] = [];
    const mensagens: MensagemDoWacli[] = [];
    for (let i = 0; i < total; i += 1) {
      const telefone = `55119000${String(10_000 + i)}`;
      // A conversa 0 é a mais recente; a última, a mais velha.
      const quando = new Date(Date.parse(ALVO) - (i + 1) * 60_000).toISOString();
      chats.push(chatDoWacli({ jid: jid(telefone), name: `Nome ${i}`, last_message_ts: quando }));
      mensagens.push(msg(jid(telefone), false, quando, `${CANARIO} pergunta ${i}`));
    }
    return { chats, mensagens };
  }

  test("no máximo 30 consultas de número novo por rodada, das conversas mais recentes; o resto fica para a próxima, com cortado", async () => {
    const conectores = await ligado(muitas(35));
    const primeira = daFonte(await conectores.sincronizar());
    expect(consultasAoCrm().length).toBe(CONSULTAS_DE_NUMERO_POR_RODADA);
    expect(consultasAoCrm()).toEqual(Array.from({ length: 30 }, (_, i) => `55119000${String(10_000 + i)}`));
    expect(primeira).toMatchObject({ situacao: "leu", cortado: true });
    expect(conectores.leituraDeConversas()?.cortado).toBe(true);
    expect(Object.keys(estados()).length).toBe(30);

    const segunda = daFonte(await conectores.sincronizar());
    expect(consultasAoCrm().slice(30)).toEqual(Array.from({ length: 5 }, (_, i) => `55119000${String(10_030 + i)}`));
    expect(segunda).toMatchObject({ situacao: "leu", cortado: false });
    expect(conectores.leituraDeConversas()?.cortado).toBe(false);
  });
});

describe("teto de 200 conversas do chats list", () => {
  const grupos = (total: number) =>
    Array.from({ length: total }, (_, i) => chatDoWacli({ jid: `1203630000${String(10_000 + i)}@g.us`, kind: "group", name: `Grupo ${i}`, last_message_ts: new Date(Date.parse(ALVO) - (i + 1) * 60_000).toISOString() }));

  test("200 conversas recentes, grupos inclusos: pode ter ficado conversa de fora, e a fonte sai cortada", async () => {
    const conectores = await ligado({ chats: grupos(200), mensagens: [] });
    expect(daFonte(await conectores.sincronizar())).toMatchObject({ situacao: "leu", cortado: true });
    expect(conectores.leituraDeConversas()?.cortado).toBe(true);
  });

  test("200 conversas com uma de mais de 30 dias no fim: a lista cobre todas as ativas", async () => {
    const velha = chatDoWacli({ jid: jid(TEL.antigo), name: "Nome Canário Oito", last_message_ts: antes(31) });
    const conectores = await ligado({ chats: [...grupos(199), velha], mensagens: [] });
    expect(daFonte(await conectores.sincronizar())).toMatchObject({ situacao: "leu", cortado: false });
  });
});

describe("falhas no meio da fonte", () => {

  test("mensagem ilegível não tira a conversa de Responder nem a deixa fora: tem_ilegiveis e cortado, sem texto no registro", async () => {
    const leituras = cenario();
    const conectores = await ligado(leituras);
    await conectores.sincronizar();
    // A conta responde ao cliente único e o cliente manda uma mensagem com id fora da regra; o mesmo no @lid, que estava em Esperando.
    const ilegivel = (conversa: string, em: string) => msg(conversa, false, em, `${CANARIO} pergunta que não dá para ler`, { MsgID: "id fora da regra!" });
    const depois = {
      ...leituras,
      chats: leituras.chats?.map((c) => (c.jid === jid(TEL.unico) || c.jid === LID ? { ...c, last_message_ts: antes(0, "14:45:00") } : c)),
      mensagens: [...(leituras.mensagens ?? []), msg(jid(TEL.unico), true, antes(0, "14:30:00"), `${CANARIO} segue`), ilegivel(jid(TEL.unico), antes(0, "14:45:00")), ilegivel(LID, antes(0, "14:45:00"))],
    };
    bancada.roteiro({ auth: [], sync: [], leituras: depois });
    const rodada = await conectores.sincronizar();
    expect(daFonte(rodada)).toMatchObject({ situacao: "leu", cortado: true });
    const itens = conectores.leituraDeConversas()?.itens ?? [];
    expect(itens.find((item) => item.telefone === `+${TEL.unico}`)?.situacao).toMatchObject({ tipo: "responder", desde: new Date(antes(0, "14:00:00")).toISOString(), tem_ilegiveis: true });
    expect(itens.find((item) => item.telefone === `+${TEL.lid}`)?.situacao).toMatchObject({ tipo: "responder", novas: 0, tem_ilegiveis: true });
    expect(itens.find((item) => item.telefone === `+${TEL.doisClientes}`)?.situacao).toMatchObject({ tipo: "responder", tem_ilegiveis: false });
    const registro = bancada.linhasDoRegistro.join("\n");
    expect(registro).toContain("sincronizacao.mensagens_ilegiveis");
    expect(registro).not.toContain(CANARIO);
  });

  test("cliente com mais mensagens do que as 20 lidas, sem a da conta entre elas: mais_que_o_lido", async () => {
    const leituras = cenario();
    const muitas = Array.from({ length: 25 }, (_, i) => msg(jid(TEL.unico), false, new Date(Date.parse(antes(0, "13:00:00")) + i * 60_000).toISOString(), `${CANARIO} pergunta ${i}`));
    const conectores = await ligado({ ...leituras, mensagens: [...(leituras.mensagens ?? []), ...muitas] });
    await conectores.sincronizar();
    const itens = conectores.leituraDeConversas()?.itens ?? [];
    expect(itens.find((item) => item.telefone === `+${TEL.unico}`)?.situacao).toMatchObject({ tipo: "responder", novas: 20, mais_que_o_lido: true });
    expect(itens.find((item) => item.telefone === `+${TEL.doisClientes}`)?.situacao).toMatchObject({ tipo: "responder", novas: 1, mais_que_o_lido: false });
  });
});
