import { describe, expect, test } from "bun:test";
import {
  decidirIgnorar,
  listarDuvidas,
  listarNaoClientes,
  montarBlocosDeConversas,
  textoExterno,
  vinculoDe,
  SEM_CONVERSAS,
  type ConversaDeEmail,
  type ConversaLida,
  type DadosDasConversas,
  type DadosDoEmail,
  type EnderecoEmail,
  type IdContaEmail,
  type SituacaoDoEmail,
  type EstadoWhatsapp,
  type Instante,
  type MarcaDeConversaIgnorada,
  type Dia,
  type Telefone,
  type VinculoDeContato,
} from "./index";

const LIDO = "2026-11-13T12:00:00.000Z" as Instante;
const CONECTADO: EstadoWhatsapp = { fase: "conectado", conta: { telefone: "+5511912345678" as Telefone }, verificadoEm: LIDO, espelho: "ao_vivo", ultimaAtividade: LIDO };
const telefone = (n: number) => `+55119000000${String(n).padStart(2, "0")}` as Telefone;
const cliente = (id: number) => ({ id, nome: textoExterno(`Cliente ${id}`), cidade: textoExterno("Curitiba"), uf: textoExterno("PR") });

function responder(n: number, desde: string, extras: Partial<Extract<ConversaLida["situacao"], { tipo: "responder" }>> = {}): ConversaLida {
  return {
    conversa: `${telefone(n).slice(1)}@s.whatsapp.net`,
    telefone: telefone(n),
    nome: textoExterno(`Nome ${n}`),
    ultimaMensagemEm: desde as Instante,
    contaFalouEm: null,
    situacao: { tipo: "responder", desde: desde as Instante, novas: 1, em_quarentena: false, mensagens_em_quarentena: [], sinais: [], tem_ilegiveis: false, mais_que_o_lido: false, ...extras },
  };
}

const auto = (n: number) => vinculoDe("whatsapp", telefone(n), { estado: "auto", cliente: cliente(n) }, LIDO);
const naoCliente = (n: number, decididoEm: Instante = LIDO): VinculoDeContato => ({
  canal: "whatsapp",
  chave: telefone(n),
  conferidoEm: LIDO,
  estado: "nao_cliente",
  decididoEm,
  motivo: "varios_clientes",
  candidatos: [cliente(n), cliente(n + 50)],
});
const confirmado = (n: number): VinculoDeContato => ({ canal: "whatsapp", chave: telefone(n), conferidoEm: LIDO, estado: "confirmado", cliente: cliente(n), decididoEm: LIDO });

function dados(itens: ConversaLida[], vinculos: VinculoDeContato[], ignoradas: MarcaDeConversaIgnorada[] = [], cortado = false): DadosDasConversas {
  return { leitura: { lidoEm: LIDO, itens, cortado }, vinculos: new Map(vinculos.map((v) => [v.chave, v])), ignoradas };
}

describe("blocos de conversas do Meu dia", () => {

  test("leitura sem itens é sem_itens, e o corte da leitura vai aos dois blocos", () => {
    const blocos = montarBlocosDeConversas(dados([], [], [], true), CONECTADO);
    expect(blocos.responder).toMatchObject({ itens: [], motivo: "sem_itens", cortado: true, lido_em: LIDO });
    expect(blocos.esperando_cliente).toMatchObject({ motivo: "sem_itens", cortado: true });
  });
});

describe("decidirIgnorar, a regra única de proposta, cliente e conversa", () => {
  const base = { quem: "vendedor", motivo: null, trouxeMotivo: false, semItem: null, marcaDoVendedor: false, pertoDoBloqueio: null } as const;
  const codigo = (r: ReturnType<typeof decidirIgnorar>) => (r.ok ? "ok" : r.erro.codigo);

  test("motivo fora da forma é recusado, mesmo para o vendedor", () => {
    expect(codigo(decidirIgnorar({ ...base, trouxeMotivo: true }))).toBe("entrada_invalida");
  });

  test("item fora do Meu dia é nao_encontrado, antes de qualquer regra do agente", () => {
    expect(codigo(decidirIgnorar({ ...base, semItem: "não está" }))).toBe("nao_encontrado");
    expect(codigo(decidirIgnorar({ ...base, quem: "agente", motivo: "o vendedor pediu", semItem: "não está", marcaDoVendedor: true }))).toBe("nao_encontrado");
  });
});

describe("números marcados como não cliente", () => {
  test("do mais novo para o mais antigo, com o nome da conversa lida ou null, sem depender do CRM", () => {
    const lidas = [{ ...responder(1, "2026-11-13T11:00:00Z"), nome: textoExterno("Nome Canário Um") }, { ...responder(2, "2026-11-13T12:00:00Z"), nome: null }];
    const lista = listarNaoClientes(
      dados(lidas, [naoCliente(1, "2026-11-13T10:00:00.000Z" as Instante), naoCliente(2, "2026-11-13T13:00:00.000Z" as Instante), naoCliente(3, "2026-11-12T09:00:00.000Z" as Instante), auto(4), confirmado(5)]),
    );
    expect<unknown>(lista).toEqual([
      { canal: "whatsapp", telefone: telefone(2), nome_no_whatsapp: null, decidido_em: "2026-11-13T13:00:00.000Z" },
      { canal: "whatsapp", telefone: telefone(1), nome_no_whatsapp: "Nome Canário Um", decidido_em: "2026-11-13T10:00:00.000Z" },
      { canal: "whatsapp", telefone: telefone(3), nome_no_whatsapp: null, decidido_em: "2026-11-12T09:00:00.000Z" },
    ]);
    expect(listarNaoClientes(SEM_CONVERSAS)).toEqual([]);
  });
});

describe("blocos com e-mail", () => {
  const CONTA = "11111111-1111-4111-8111-111111111111" as IdContaEmail;
  const OUTRA = "22222222-2222-4222-8222-222222222222" as IdContaEmail;
  const endereco = (n: number) => `cliente${n}@cliente.exemplo.test` as EnderecoEmail;
  const conversa = (n: number, desde: string, situacao: Partial<Extract<SituacaoDoEmail, { tipo: "responder" }>> = {}, contaId: IdContaEmail = CONTA): ConversaDeEmail => ({
    contaId,
    conversa: `m:${n}`,
    id: `e-${String(n).padStart(16, "0")}`,
    ultimaEm: desde as Instante,
    situacao: {
      tipo: "responder",
      desde: desde as Instante,
      novas: 1,
      endereco: endereco(n),
      nome: textoExterno(`Nome ${n}`),
      assunto: textoExterno(`Assunto ${n}`),
      ultimo_email: `entrada-1-${n}`,
      em_quarentena: false,
      mensagens_em_quarentena: [],
      sinais: [],
      ...situacao,
    },
  });
  const vinculoDeEmail = (n: number, estado: "auto" | "ambiguo" | "sem_cliente" | "nao_cliente" | "confirmado"): VinculoDeContato => {
    const chave = endereco(n);
    if (estado === "auto") return vinculoDe("email", chave, { estado, cliente: cliente(n) }, LIDO);
    if (estado === "ambiguo") return vinculoDe("email", chave, { estado, motivo: "sem_prova_do_email", candidatos: [cliente(n)] }, LIDO);
    if (estado === "sem_cliente") return vinculoDe("email", chave, { estado }, LIDO);
    if (estado === "confirmado") return { canal: "email", chave, conferidoEm: LIDO, estado: "confirmado", cliente: cliente(n), decididoEm: LIDO };
    return { canal: "email", chave, conferidoEm: LIDO, estado: "nao_cliente", decididoEm: LIDO, motivo: "sem_prova_do_email", candidatos: [cliente(n)] };
  };
  const contas = [{ id: CONTA, rotulo: "Profills", conectada: true }];
  const comEmail = (email: Partial<DadosDoEmail>, whatsapp: Partial<DadosDasConversas> = {}): DadosDasConversas => ({
    leitura: null,
    vinculos: new Map(),
    ignoradas: [],
    ...whatsapp,
    email: { contas, conversas: [], vinculos: new Map(), ignoradas: [], lidoEm: new Map([[CONTA, LIDO]]), semEnviados: new Set(), ...email },
  });
  const vinculos = (...lista: VinculoDeContato[]) => new Map(lista.map((v) => [v.chave, v]));
  const DESCONECTADO: EstadoWhatsapp = { fase: "desconectado" };

  test("conversa de conta fora de conectado não entra, e o e-mail dela não conta como lido", () => {
    const blocos = montarBlocosDeConversas(
      comEmail({
        contas: [{ id: CONTA, rotulo: "Profills", conectada: true }, { id: OUTRA, rotulo: "Pessoal", conectada: false }],
        conversas: [conversa(1, "2026-11-13T10:00:00Z"), conversa(2, "2026-11-13T11:00:00Z", {}, OUTRA)],
        vinculos: vinculos(vinculoDeEmail(1, "auto"), vinculoDeEmail(2, "auto")),
        lidoEm: new Map([[CONTA, LIDO], [OUTRA, "2026-11-01T00:00:00.000Z" as Instante]]),
      }),
      DESCONECTADO,
    );
    expect(blocos.responder.itens.map((i) => i.canal === "email" && i.conta.rotulo)).toEqual(["Profills"]);
    expect(blocos.responder.email).toEqual({ lido_em: LIDO, motivo: null, cortado: false, contas_lidas: 1, contas: 2, contas_sem_enviados: [] });
  });

  test.each([
    ["sem conta nenhuma", [], new Map(), [], "email_sem_conta"],
    ["com contas e nenhuma conectada", [{ id: CONTA, rotulo: "Profills", conectada: false }], new Map(), [], "email_sem_conta_conectada"],
    ["conta conectada e nenhuma lida", contas, new Map(), [], "sem_leitura"],
    ["leitura e nenhum item de e-mail", contas, new Map([[CONTA, LIDO]]), [], "sem_itens"],
  ] as const)("email.motivo %s é %s", (_nome, contasDoCaso, lidoEm, conversas, motivo) => {
    const bloco = montarBlocosDeConversas(comEmail({ contas: contasDoCaso, lidoEm, conversas }), DESCONECTADO).responder;
    expect(bloco.email.motivo).toBe(motivo);
    expect(bloco.email.contas).toBe(contasDoCaso.length);
  });

  test("email.cortado: conta conectada ainda não lida inteira, ou remetente candidato sem vínculo; endereço grande demais não conta", () => {
    const um = (extra: Partial<DadosDoEmail>) => montarBlocosDeConversas(comEmail(extra), DESCONECTADO).responder.email.cortado;
    const c1 = conversa(1, "2026-11-13T10:00:00Z");
    expect(um({ conversas: [c1], vinculos: vinculos(vinculoDeEmail(1, "auto")) })).toBe(false);
    expect(um({ conversas: [c1], vinculos: vinculos() })).toBe(true);
    expect(um({ conversas: [c1], vinculos: vinculos(vinculoDeEmail(1, "sem_cliente")) })).toBe(false);
    expect(um({ conversas: [], lidoEm: new Map() })).toBe(true);
    const grande = conversa(2, "2026-11-13T10:00:00Z", { endereco: `${"a".repeat(200)}@cliente.exemplo.test` as EnderecoEmail });
    expect(um({ conversas: [grande], vinculos: vinculos() })).toBe(false);
    const soDeConta = { ...c1, situacao: { tipo: "nada", de_fora: null } as SituacaoDoEmail };
    expect(um({ conversas: [soDeConta], vinculos: vinculos() })).toBe(false);
  });

  test("Qual cliente? leva o endereço ambíguo pela conversa mais à vista: a de Responder, mesmo mais antiga que outra do mesmo remetente", () => {
    const outraConversa: ConversaDeEmail = { ...conversa(9, "2026-11-13T09:00:00Z"), situacao: { tipo: "nada", de_fora: { ...(conversa(3, "2026-11-13T09:00:00Z").situacao as Extract<SituacaoDoEmail, { tipo: "responder" }>) } }, id: "e-0000000000000099" };
    const lista = listarDuvidas(comEmail({ conversas: [conversa(3, "2026-11-13T03:00:00Z"), outraConversa], vinculos: vinculos(vinculoDeEmail(3, "ambiguo"), vinculoDeEmail(1, "auto")) }));
    expect<unknown>(lista).toEqual([
      {
        canal: "email",
        endereco: endereco(3),
        nome_do_remetente: "Nome 3",
        id: conversa(3, "x").id,
        conta: { id: CONTA, rotulo: "Profills" },
        ultimo_email: "entrada-1-3",
        em_quarentena: false,
        vinculo: "ambiguo",
        cliente: null,
        candidatos: [cliente(3)],
        motivo_da_duvida: "sem_prova_do_email",
        onde: { tipo: "responder" },
        ultima_em: "2026-11-13T03:00:00Z",
      },
    ]);
  });

  test("Qual cliente? do e-mail: fora dos blocos diz onde a conversa está; sem conversa numa conta conectada, antiga ou não lida", () => {
    const nada: ConversaDeEmail = { ...conversa(4, "2026-11-10T10:00:00Z"), situacao: { tipo: "nada", de_fora: conversa(4, "2026-11-10T10:00:00Z").situacao as Extract<SituacaoDoEmail, { tipo: "responder" }> } };
    const ignorada = conversa(5, "2026-11-12T10:00:00Z");
    const daDesconectada = conversa(6, "2026-11-13T10:00:00Z", {}, OUTRA);
    const casos = comEmail({
      contas: [...contas, { id: OUTRA, rotulo: "Pessoal", conectada: false }],
      conversas: [nada, ignorada, daDesconectada],
      vinculos: vinculos(vinculoDeEmail(4, "ambiguo"), vinculoDeEmail(5, "ambiguo"), vinculoDeEmail(6, "ambiguo"), vinculoDeEmail(7, "ambiguo")),
      ignoradas: [{ tipo: "conversa", id: ignorada.id, nome: textoExterno("x"), quem: "vendedor", motivo: null, ate: "2026-11-20" as Dia }],
    });
    const onde = (lista: ReturnType<typeof listarDuvidas>) => lista.map((d) => [d.canal === "email" && d.endereco, d.onde, d.canal === "email" && d.id]);
    expect<unknown>(onde(listarDuvidas(casos))).toEqual([
      [endereco(5), { tipo: "ignorada", ate: "2026-11-20" }, ignorada.id],
      [endereco(4), { tipo: "nada" }, nada.id],
      [endereco(6), { tipo: "antiga" }, null],
      [endereco(7), { tipo: "antiga" }, null],
    ]);
    // Sem conta conectada já lida, a Secretária não sabe se a conversa é antiga.
    expect<unknown>(onde(listarDuvidas({ ...casos, email: { ...casos.email!, lidoEm: new Map() } })).map(([, lugar]) => lugar)).toEqual([{ tipo: "ignorada", ate: "2026-11-20" }, { tipo: "nada" }, { tipo: "nao_lida" }, { tipo: "nao_lida" }]);
  });
});
