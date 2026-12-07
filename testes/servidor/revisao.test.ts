import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { caminhosDosDados } from "../../nucleo/ambiente";
import { abrirBanco } from "../../nucleo/banco";
import type { EstadoPainel } from "../../nucleo/dominio";
import type { CartaoVisto } from "../../nucleo/escritas";
import type { ConversaPendente, RevisaoPendente } from "../../nucleo/revisao";
import { ALVO, CANARIO, GRUPO, TEL, antes, cadastrarClientes, cenario, jid, msg } from "../falsos/conversas";
import { atendimentoFalso, iniciarCrmFalso, type CrmFalso } from "../falsos/crm";
import { chatDoWacli, type LeiturasDoWacliFalso } from "../falsos/wacli";
import { rodar } from "../cli/rodar";
import { ESPELHAR, PAREAR, conectarWhatsappNoPalco, subirPalco, type Palco } from "./palco";

setDefaultTimeout(60_000);

let palco: Palco | null = null;
let crm: CrmFalso | null = null;

afterEach(async () => {
  await palco?.limpar();
  await crm?.parar();
  palco = null;
  crm = null;
});

type Envelope<T> = { ok: true; dados: T } | { ok: false; erro: { codigo: string; mensagem: string; acao: string; atual?: unknown } };
const comCorpo = (corpo: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(corpo), headers: { "Content-Type": "application/json" } });

async function envelope<T>(resposta: Promise<Response>): Promise<Envelope<T> & { status: number }> {
  const feita = await resposta;
  return { status: feita.status, ...((await feita.json()) as Envelope<T>) };
}

async function dados<T>(resposta: Promise<Response>): Promise<T> {
  const lido = await envelope<T>(resposta);
  if (!lido.ok) throw new Error(`a API recusou: ${JSON.stringify(lido.erro)}`);
  return lido.dados;
}

/** O JSON como chega: as marcas de tipo são só texto. */
type Cru<T> = T extends string ? string : T extends readonly (infer U)[] ? Cru<U>[] : T extends object ? { [K in keyof T]: Cru<T[K]> } : T;
type Pendentes = Cru<RevisaoPendente>;
type Conversa = Cru<ConversaPendente>;

const pendentes = (p: Palco, consulta = "") => dados<Pendentes>(p.agente(`/api/revisao/pendentes${consulta}`));
const daConversa = (lista: Pendentes, telefone: string): Conversa | undefined => lista.conversas.find((c) => c.telefone === `+${telefone}`);
const marcar = (p: Palco, c: { conversa: string; trecho: { primeira: { id: string }; ultima: { id: string } } }, desfecho = "nada_a_registrar") =>
  envelope<{ nova: boolean; desfecho: string; ate: { id: string } }>(
    p.agente("/api/revisao/marcar", comCorpo({ canal: "whatsapp", conversa: c.conversa, primeira: c.trecho.primeira.id, ultima: c.trecho.ultima.id, desfecho })),
  );
const ATENDIMENTO = (assunto: string) => ({ cliente_id: 9201, assunto, status: "Concluído" });
const propor = (p: Palco, origem: { conversa: string; primeira: string; ultima: string } | null, extra: { id?: string; assunto?: string } = {}) =>
  envelope<CartaoVisto>(
    p.agente(
      "/api/escritas",
      comCorpo({
        ...(extra.id === undefined ? {} : { id: extra.id }),
        tool: "registrar_atendimento",
        dados: ATENDIMENTO(extra.assunto ?? "Pediu a proposta"),
        ...(origem === null ? {} : { origem: { canal: "whatsapp", ...origem } }),
      }),
    ),
  );
const origemDe = (c: Conversa) => ({ conversa: c.conversa, primeira: c.trecho.primeira.id, ultima: c.trecho.ultima.id });

/** Sobe o servidor com o CRM e o wacli falsos, conecta os dois e sincroniza uma vez, com o relógio em `ALVO`. */
async function subirSincronizado(preparar: (falso: CrmFalso) => void = () => {}): Promise<{ p: Palco; falso: CrmFalso }> {
  let p: Palco | null = null;
  const falso = iniciarCrmFalso({ agora: () => Date.parse(p === null ? new Date().toISOString() : p.bancada.ambiente.agora()) });
  crm = falso;
  p = await subirPalco({ crmRecurso: falso.recurso, crmClientId: falso.clientId });
  palco = p;
  p.bancada.avancar(Date.parse(ALVO) - Date.now());
  cadastrarClientes(falso);
  preparar(falso);
  const eventos = await p.eventosDoPainel();
  const destino = (await p.painel("/oauth/crm/iniciar")).headers.get("location");
  if (destino === null) throw new Error("o painel não abriu o login do CRM");
  await p.cru(`/oauth/crm/retorno?${await falso.autorizar(destino)}`, { headers: { "Sec-Fetch-Site": "cross-site" } });
  await eventos.ate((e: EstadoPainel) => e.conectores.crm.estado.fase === "conectado", "CRM conectado");
  await conectarWhatsappNoPalco(p, cenario());
  await dados(p.painel("/api/sincronizar", { method: "POST" }));
  return { p, falso };
}

/** Uma mensagem nova do cliente na conversa única, às 14h30, e a lista de conversas do WhatsApp em dia com ela. */
function comMensagemNova(leituras: LeiturasDoWacliFalso): { leituras: LeiturasDoWacliFalso; id: string } {
  const nova = msg(jid(TEL.unico), false, antes(0, "14:30:00"), `${CANARIO} e o frete?`);
  const chats = (leituras.chats ?? []).map((chat) => (chat.jid === jid(TEL.unico) ? chatDoWacli({ ...chat, last_message_ts: antes(0, "14:30:00") }) : chat));
  return { leituras: { ...leituras, chats, mensagens: [...(leituras.mensagens ?? []), nova] }, id: nova.MsgID };
}

describe("revisão de conversas: pendentes e marcar", () => {
  test("a lista traz as conversas com cliente e o trecho de cada uma, sem texto; à parte as ambíguas; fora o sem cliente e o grupo", async () => {
    const { p } = await subirSincronizado((falso) => falso.dados.atendimentos.push(atendimentoFalso(5001, "Concluído", falso.dia(), { cliente: { id: 9201, nome: "CANARIO Cliente 9201" } })));
    const lista = await pendentes(p);

    expect(lista.periodo).toMatchObject({ padrao: true, incluir_revisadas: false, ate: "2026-11-13" });
    // Da mensagem pendente mais antiga para a mais nova: 9h (ok), 11h (suspeita), 14h (pergunta).
    expect(lista.conversas.map((c) => c.telefone)).toEqual([`+${TEL.confirmacao}`, `+${TEL.suspeito}`, `+${TEL.unico}`]);
    const unico = daConversa(lista, TEL.unico);
    expect(unico).toMatchObject({
      conversa: jid(TEL.unico),
      vinculo: "auto",
      cliente: { id: 9201, nome: "CANARIO Cliente 9201" },
      marca: null,
      trecho: { mensagens: 1, em_quarentena: [], ilegiveis: 0, mais_depois: false },
      cartoes: [],
      atendimentos: [{ id: 5001, assunto: "CANARIO Assunto 5001", assunto_em_quarentena: false, dia: "2026-11-13", status: "Concluído" }],
    });
    expect(unico?.ler.comando).toBe(`bun secretaria wa messages list --chat ${jid(TEL.unico)} --after ${unico?.ler.depois.replace(/\.\d{3}Z$/, "Z")} --before 2026-11-13T14:00:01Z --asc --limit 200`);
    expect(daConversa(lista, TEL.suspeito)?.trecho.em_quarentena).toEqual([expect.stringMatching(/^3EB0CANARIO\d+$/)]);
    expect(lista.escolher_cliente.map((c) => [c.telefone, c.motivo, c.motivo_da_duvida])).toEqual([
      [`+${TEL.variante}`, "ambiguo", "variante_do_9"],
      [`+${TEL.doisClientes}`, "ambiguo", "varios_clientes"],
    ]);
    expect(lista.fora).toEqual({ nao_cliente: 0, sem_cliente: 1, ignoradas: 0, ja_revisadas: 0 });
    expect(JSON.stringify(lista)).not.toContain(GRUPO);
    expect(lista.atendimentos).toMatchObject({ motivo: null, erro: null });
    // Nenhum texto de mensagem sai na lista.
    expect(JSON.stringify(lista)).not.toContain(CANARIO);
  });

  test("marcar tudo e pedir de novo não traz nada; marcar de novo o mesmo trecho não grava outro", async () => {
    const { p } = await subirSincronizado();
    const primeira = await pendentes(p);
    for (const conversa of primeira.conversas) expect((await marcar(p, conversa)).ok).toBe(true);
    const segunda = await pendentes(p);
    expect(segunda.conversas).toEqual([]);
    expect(segunda.fora).toEqual({ nao_cliente: 0, sem_cliente: 1, ignoradas: 0, ja_revisadas: 3 });
    // Com as revisadas, elas voltam para a lista e não contam como já revisadas.
    const comRevisadas = await pendentes(p, "?incluir_revisadas=1");
    expect(comRevisadas.conversas.length).toBe(3);
    expect(comRevisadas.fora.ja_revisadas).toBe(0);

    const unico = daConversa(primeira, TEL.unico);
    if (unico === undefined) throw new Error("sem a conversa única");
    const repetida = await marcar(p, unico);
    expect(repetida).toMatchObject({ ok: true, dados: { nova: false, desfecho: "nada_a_registrar" } });
    const outroDesfecho = await marcar(p, unico, "ja_no_crm");
    expect(outroDesfecho).toMatchObject({ status: 409, ok: false, erro: { codigo: "trecho_ja_revisado", atual: { desfecho: "nada_a_registrar", ate: { id: unico.trecho.ultima.id } } } });
  });

  test("mensagem nova depois da marca traz a conversa de volta, só com o trecho novo", async () => {
    const { p } = await subirSincronizado();
    const unico = daConversa(await pendentes(p), TEL.unico);
    if (unico === undefined) throw new Error("sem a conversa única");
    await marcar(p, unico, "ja_no_crm");
    const { leituras, id } = comMensagemNova(cenario());
    p.bancada.roteiro({ auth: PAREAR, sync: ESPELHAR, leituras });

    const volta = daConversa(await pendentes(p), TEL.unico);
    expect(volta?.trecho).toMatchObject({ primeira: { id }, ultima: { id }, mensagens: 1 });
    expect(volta?.marca).toMatchObject({ desfecho: "ja_no_crm", escrita_id: null, ate: { id: unico.trecho.ultima.id } });
    expect(volta?.ler.depois).toBe(unico.trecho.ultima.em);
    // O Meu dia mostra a última revisão na conversa.
    const dia = await dados<{ responder: { itens: { telefone: string; revisao: unknown }[] } }>(p.painel("/api/meu-dia"));
    expect(dia.responder.itens.find((i) => i.telefone === `+${TEL.unico}`)?.revisao).toMatchObject({ desfecho: "ja_no_crm", escrita_id: null, ate: { id: unico.trecho.ultima.id } });
  });

  test("incluir as revisadas traz de volta o que foi marcado, e o período pedido corta pelo dia", async () => {
    const { p } = await subirSincronizado();
    const unico = daConversa(await pendentes(p), TEL.unico);
    if (unico === undefined) throw new Error("sem a conversa única");
    await marcar(p, unico);
    expect(daConversa(await pendentes(p), TEL.unico)).toBeUndefined();
    expect(daConversa(await pendentes(p, "?incluir_revisadas=1"), TEL.unico)?.trecho.ultima.id).toBe(unico.trecho.ultima.id);
    const ontem = await pendentes(p, "?de=2026-11-12&ate=2026-11-12&incluir_revisadas=1");
    expect(ontem.conversas).toEqual([]);
    expect(ontem.periodo).toEqual({ de: "2026-11-12", ate: "2026-11-12", padrao: false, incluir_revisadas: true });
    expect(await envelope(p.agente("/api/revisao/pendentes?de=2026-08-01&ate=2026-11-13"))).toMatchObject({ status: 400, erro: { codigo: "entrada_invalida" } });
    expect(await envelope(p.agente("/api/revisao/pendentes?de=2026-11-12"))).toMatchObject({ status: 400, erro: { codigo: "entrada_invalida" } });
  });

  test("o período que começa antes dos 92 dias da leitura do WhatsApp é recusado sem ler o wacli; dentro do limite, passa", async () => {
    const { p } = await subirSincronizado();
    // O relógio está em 13/11/2026: o primeiro dos 92 dias é 14/08/2026.
    const antesDaRecusa = p.bancada.chamadas().length;
    const recusa = await envelope(p.agente("/api/revisao/pendentes?de=2026-08-13&ate=2026-08-20"));
    expect(recusa).toMatchObject({ status: 400, erro: { codigo: "entrada_invalida" } });
    expect(recusa.ok ? "" : recusa.erro.mensagem).toContain("só os últimos 92 dias: desde 2026-08-14");
    expect(recusa.ok ? "" : recusa.erro.mensagem).toContain("o vendedor vê no próprio WhatsApp");
    expect(p.bancada.chamadas().length).toBe(antesDaRecusa);
    const noLimite = await pendentes(p, "?de=2026-08-14&ate=2026-11-13");
    expect(noLimite.periodo).toEqual({ de: "2026-08-14", ate: "2026-11-13", padrao: false, incluir_revisadas: false });
  });

  test("CRM fora do ar: as conversas vêm, com os atendimentos como não lidos", async () => {
    const { p, falso } = await subirSincronizado();
    falso.botoes.ferramentasForaDoAr.add("meus_atendimentos");
    const lista = await pendentes(p);
    expect(lista.conversas.length).toBe(3);
    expect(lista.conversas.map((c) => c.atendimentos)).toEqual([null, null, null]);
    expect(lista.atendimentos).toMatchObject({ motivo: "crm_falhou", erro: { codigo: "crm_fora_do_ar" }, lido_em: null });
  });

  test("conversa ambígua fica à parte e recusa marcar e cartão com origem", async () => {
    const { p } = await subirSincronizado();
    const lista = await pendentes(p);
    const ambigua = lista.escolher_cliente.find((c) => c.telefone === `+${TEL.doisClientes}`);
    if (ambigua === undefined) throw new Error("sem a conversa ambígua");
    expect(await marcar(p, ambigua)).toMatchObject({ status: 409, erro: { codigo: "vinculo_pendente", mensagem: expect.stringContaining("escolher o cliente no painel") } });
    expect(await propor(p, origemDe(ambigua as unknown as Conversa))).toMatchObject({ status: 409, erro: { codigo: "vinculo_pendente" } });
    const semCliente = await envelope(p.agente("/api/revisao/marcar", comCorpo({ canal: "whatsapp", conversa: jid(TEL.semCliente), primeira: "3EB0CANARIO9999", ultima: "3EB0CANARIO9999", desfecho: "nada_a_registrar" })));
    expect(semCliente).toMatchObject({ status: 409, erro: { codigo: "conversa_sem_cliente" } });
    expect(await envelope(p.agente("/api/revisao/marcar", comCorpo({ canal: "whatsapp", conversa: GRUPO, primeira: "3EB0CANARIO9999", ultima: "3EB0CANARIO9999", desfecho: "nada_a_registrar" })))).toMatchObject({
      status: 400,
      erro: { codigo: "entrada_invalida" },
    });
  });

  test("o painel não chama as rotas da revisão; o agente chama", async () => {
    const { p } = await subirSincronizado();
    expect(await envelope(p.painel("/api/revisao/pendentes"))).toMatchObject({ status: 401, erro: { codigo: "nao_autorizado" } });
    expect(await envelope(p.painel("/api/revisao/marcar", comCorpo({})))).toMatchObject({ status: 401, erro: { codigo: "nao_autorizado" } });
    expect((await envelope(p.agente("/api/revisao/pendentes"))).status).toBe(200);
  });
});

describe("revisão de conversas: cartão com origem", () => {
  test("o cartão leva a origem, que o painel e o agente veem, e um segundo cartão do mesmo trecho é recusado com o id do primeiro", async () => {
    const { p } = await subirSincronizado();
    const unico = daConversa(await pendentes(p), TEL.unico);
    if (unico === undefined) throw new Error("sem a conversa única");
    const primeiro = await propor(p, origemDe(unico));
    if (!primeiro.ok) throw new Error(JSON.stringify(primeiro.erro));
    const origem = { canal: "whatsapp", conversa: unico.conversa, primeira: unico.trecho.primeira, ultima: unico.trecho.ultima };
    expect(primeiro.dados.origem as unknown).toEqual(origem);
    expect((await dados<CartaoVisto>(p.painel(`/api/escritas/${primeiro.dados.id}`))).origem as unknown).toEqual(origem);
    // A origem não entra no hash: o mesmo texto sem origem tem o mesmo hash.
    const semOrigem = await propor(p, null);
    expect(semOrigem.ok && semOrigem.dados.hash).toBe(primeiro.dados.hash);

    const segundo = await propor(p, origemDe(unico), { assunto: "Outro texto" });
    expect(segundo).toMatchObject({ status: 409, ok: false, erro: { codigo: "trecho_com_cartao", atual: { id: primeiro.dados.id } } });
    expect(segundo.ok ? "" : segundo.erro.mensagem).toContain(primeiro.dados.id);

    // O cartão marcou a conversa: ela sai dos pendentes e traz o cartão quando volta com as revisadas.
    expect(daConversa(await pendentes(p), TEL.unico)).toBeUndefined();
    const comRevisadas = daConversa(await pendentes(p, "?incluir_revisadas=1"), TEL.unico);
    expect(comRevisadas?.marca).toMatchObject({ desfecho: "cartao", escrita_id: primeiro.dados.id });
    expect(comRevisadas?.cartoes).toEqual([{ id: primeiro.dados.id, estado: "rascunho", de: unico.trecho.primeira, ate: unico.trecho.ultima }]);
  });

  test("trecho cujo cartão o vendedor descartou é recusado; mensagem nova pode virar outro cartão", async () => {
    const { p } = await subirSincronizado();
    const unico = daConversa(await pendentes(p), TEL.unico);
    if (unico === undefined) throw new Error("sem a conversa única");
    const cartao = await propor(p, origemDe(unico));
    if (!cartao.ok) throw new Error(JSON.stringify(cartao.erro));
    expect((await envelope(p.painel(`/api/escritas/${cartao.dados.id}/descartar`, comCorpo({ hash: cartao.dados.hash, versao: cartao.dados.versao })))).ok).toBe(true);

    expect(await propor(p, origemDe(unico))).toMatchObject({ status: 409, erro: { codigo: "trecho_descartado", atual: { id: cartao.dados.id, estado: "descartado" } } });

    const { leituras, id } = comMensagemNova(cenario());
    p.bancada.roteiro({ auth: PAREAR, sync: ESPELHAR, leituras });
    const volta = daConversa(await pendentes(p), TEL.unico);
    expect(volta?.trecho.primeira.id).toBe(id);
    expect(volta?.cartoes.map((c) => [c.id, c.estado])).toEqual([[cartao.dados.id, "descartado"]]);
    if (volta === undefined) throw new Error("a conversa não voltou");
    expect((await propor(p, origemDe(volta))).ok).toBe(true);
  });

  test("o cartão que o agente retirou não barra outro do mesmo trecho", async () => {
    const { p } = await subirSincronizado();
    const unico = daConversa(await pendentes(p), TEL.unico);
    if (unico === undefined) throw new Error("sem a conversa única");
    const cartao = await propor(p, origemDe(unico));
    if (!cartao.ok) throw new Error(JSON.stringify(cartao.erro));
    expect((await envelope(p.agente(`/api/escritas/${cartao.dados.id}/retirar`, { method: "POST" }))).ok).toBe(true);
    expect(daConversa(await pendentes(p), TEL.unico)?.trecho.ultima.id).toBe(unico.trecho.ultima.id);
    expect((await propor(p, origemDe(unico))).ok).toBe(true);
  });

  test("repetir com o mesmo id cria um cartão e um trecho; com outra origem é conflito", async () => {
    const { p } = await subirSincronizado();
    const lista = await pendentes(p);
    const unico = daConversa(lista, TEL.unico);
    const suspeito = daConversa(lista, TEL.suspeito);
    if (unico === undefined || suspeito === undefined) throw new Error("sem as conversas");
    const id = crypto.randomUUID();
    const primeiro = await propor(p, origemDe(unico), { id });
    const segundo = await propor(p, origemDe(unico), { id });
    if (!primeiro.ok || !segundo.ok) throw new Error("o propor recusou");
    expect(segundo.dados).toEqual(primeiro.dados);
    expect(await propor(p, origemDe(suspeito), { id })).toMatchObject({ status: 409, erro: { codigo: "conflito_da_escrita" } });
    expect((await dados<{ escritas: unknown[] }>(p.agente("/api/escritas"))).escritas).toHaveLength(1);

    let linhas: unknown = null;
    await p.reiniciar(() => {
      const banco = abrirBanco(caminhosDosDados(p.bancada.ambiente).banco);
      linhas = banco.sqlite.query("SELECT desfecho, escrita_id FROM revisao_de_conversa").all();
      banco.fechar();
    });
    expect(linhas).toEqual([{ desfecho: "cartao", escrita_id: id }]);
  });

  test("o cartão de uma conversa é do cliente dela", async () => {
    const { p } = await subirSincronizado();
    const unico = daConversa(await pendentes(p), TEL.unico);
    if (unico === undefined) throw new Error("sem a conversa única");
    const deOutro = await envelope(
      p.agente("/api/escritas", comCorpo({ tool: "registrar_atendimento", dados: { cliente_id: 9206, assunto: "x", status: "Pendente" }, origem: { canal: "whatsapp", ...origemDe(unico) } })),
    );
    expect(deOutro).toMatchObject({ status: 400, erro: { codigo: "entrada_invalida" } });
  });
});

describe("revisão de conversas pelo CLI", () => {
  test("pendentes, o comando que lê o trecho, marcar e propor com origem, sem texto de mensagem na saída", async () => {
    const { p } = await subirSincronizado();
    const dir = p.bancada.dirDados;
    const json = async <T>(args: readonly string[]) => {
      const saida = await rodar(dir, [...args, "--json"]);
      if (saida.envelope === null) throw new Error(`saída fora do envelope: ${saida.stdout} ${saida.stderr}`);
      return { codigo: saida.codigo, ...(saida.envelope as unknown as Envelope<T>) };
    };

    const lista = await json<Pendentes>(["revisao", "pendentes"]);
    if (!lista.ok) throw new Error(JSON.stringify(lista.erro));
    const unico = daConversa(lista.dados, TEL.unico);
    const suspeito = daConversa(lista.dados, TEL.suspeito);
    if (unico === undefined || suspeito === undefined) throw new Error("sem as conversas");

    // O comando de `ler` traz exatamente o trecho, e a mensagem retida chega sem texto.
    const lidas = await json<{ mensagens: { id: string; quarentena?: unknown }[] }>(suspeito.ler.comando.replace(/^bun secretaria /, "").split(" "));
    expect(lidas.ok && lidas.dados.mensagens.map((m) => m.id)).toEqual([suspeito.trecho.primeira.id]);
    expect(lidas.ok && lidas.dados.mensagens[0]?.quarentena).toBeDefined();

    const texto = await rodar(dir, ["revisao", "pendentes"]);
    expect(texto.codigo).toBe(0);
    expect(texto.stdout).toContain("CANARIO Cliente 9201");
    // Sem datas, o período começa 7 dias antes de agora, e o relógio anda entre os dois pedidos: o `--after` pode mudar de segundo.
    const [antesDoAfter = "", depoisDoAfter = ""] = unico.ler.comando.split(/ --after \S+ /);
    expect(texto.stdout).toContain(`Leia com: ${antesDoAfter} --after `);
    expect(texto.stdout).toContain(` ${depoisDoAfter}\n`);
    expect(texto.stdout).toContain(`Em quarentena, o vendedor abre no painel: ${suspeito.trecho.em_quarentena[0]}`);
    expect(texto.stdout).not.toContain(CANARIO);

    const dadosDoCartao = join(dir, "cartao-revisao.json");
    writeFileSync(dadosDoCartao, JSON.stringify(ATENDIMENTO("Pediu a proposta")));
    const origem = ["--conversa", unico.conversa, "--de-mensagem", unico.trecho.primeira.id, "--ate-mensagem", unico.trecho.ultima.id];
    const cartao = await json<CartaoVisto>(["escrita", "propor", "registrar_atendimento", "--dados", dadosDoCartao, ...origem]);
    expect(cartao).toMatchObject({ codigo: 0, ok: true, dados: { origem: { conversa: unico.conversa, primeira: { id: unico.trecho.primeira.id } } } });
    const outro = await json<CartaoVisto>(["escrita", "propor", "registrar_atendimento", "--dados", dadosDoCartao, ...origem]);
    expect(outro).toMatchObject({ codigo: 1, ok: false, erro: { codigo: "trecho_com_cartao" } });

    const marcada = await rodar(dir, ["revisao", "marcar", suspeito.conversa, "--de-mensagem", suspeito.trecho.primeira.id, "--ate-mensagem", suspeito.trecho.ultima.id, "--desfecho", "nada_a_registrar"]);
    expect(marcada.stdout).toContain("Revisão gravada");
    const depois = await json<Pendentes>(["revisao", "pendentes"]);
    expect(depois.ok && depois.dados.conversas.map((c) => c.telefone)).toEqual([`+${TEL.confirmacao}`]);
    // O cartão marcou a única e o `marcar`, a suspeita: as duas já estavam revisadas.
    expect((await rodar(dir, ["revisao", "pendentes"])).stdout).toContain("Já revisadas, sem mensagem depois da revisão: 2.");

    expect((await rodar(dir, ["revisao", "marcar", suspeito.conversa, "--de-mensagem", "x1", "--ate-mensagem", "x2", "--desfecho", "cartao"])).codigo).toBe(2);
    expect((await rodar(dir, ["revisao", "marcar", suspeito.conversa, "--de-mensagem", "x1"])).codigo).toBe(2);
    expect((await rodar(dir, ["revisao", "pendentes", "--de", "2026-11-12"])).codigo).toBe(2);
    expect((await rodar(dir, ["escrita", "propor", "registrar_atendimento", "--dados", dadosDoCartao, "--conversa", unico.conversa])).codigo).toBe(2);
  });
});
