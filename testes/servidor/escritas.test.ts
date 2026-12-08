import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { diaEm, type EstadoPainel, type RetratoDosConectores } from "../../nucleo/dominio";
import { escolherParaAprovar, novoCartao, type CartaoDaEscrita, type DesfechoDaGravacao, type Escrita } from "../../nucleo/escritas";
import type { MeuDia } from "../../nucleo/tarefas";
import { ALVO, cadastrarClientes, cenario } from "../falsos/conversas";
import { clienteFalso, iniciarCrmFalso, type CrmFalso } from "../falsos/crm";
import { conectarWhatsappNoPalco, subirPalco, type Palco } from "./palco";
import type { Server } from "bun";
import { inserirCartao, lerCartao } from "../../nucleo/banco";
import { montarRotasDeEscritas } from "../../nucleo/servidor/escritas";
import type { Publicador } from "../../nucleo/servidor/eventos";
import { montarBancada, type Bancada } from "../falsos/bancada";

setDefaultTimeout(60_000);

let palco: Palco | null = null;
let crm: CrmFalso | null = null;

afterEach(async () => {
  await palco?.limpar();
  await crm?.parar();
  palco = null;
  crm = null;
});

interface Visto {
  id: string;
  tool: string;
  estado: string;
  versao: number;
  hash: string | null;
  cliente: null | { id: number; conferido: boolean; nome?: string; cidade?: string | null };
  confiraOCliente: boolean;
  confiraOTexto: boolean;
  erro: null | { codigo: string; mensagem?: string; acao: string; detalhe?: string | null };
  recibo: null | { id: number | null; link: string | null };
  criadaEm: string;
  atualizadaEm: string;
  dados: Record<string, unknown>;
  sinais: Record<string, string[]>;
  compromisso: null | { inicio: string; fim: string | null; duracaoMin: number; fimAssumido: boolean };
  decisoes?: { acao: string; hash: string; em: string }[];
  quarentena?: { sinais: Record<string, string[]>; aviso: string };
}
type Resumo = Omit<Visto, "dados" | "sinais" | "compromisso" | "decisoes" | "quarentena">;
type Envelope<T> = { status: number } & ({ ok: true; dados: T } | { ok: false; erro: { codigo: string; mensagem: string; acao: string; atual?: Visto } });

async function envelope<T>(resposta: Promise<Response>): Promise<Envelope<T>> {
  const feita = await resposta;
  return { status: feita.status, ...((await feita.json()) as object) } as Envelope<T>;
}

async function dados<T>(resposta: Promise<Response>): Promise<T> {
  const lido = await envelope<T>(resposta);
  if (!lido.ok) throw new Error(`a API recusou: ${JSON.stringify(lido.erro)}`);
  return lido.dados;
}

const corpo = (valor?: unknown): RequestInit => ({ method: "POST", ...(valor === undefined ? {} : { body: JSON.stringify(valor), headers: { "Content-Type": "application/json" } }) });
const erroDe = (lido: Envelope<unknown>) => (lido.ok ? null : lido.erro);

const ATENDIMENTO = { cliente_id: 9201, assunto: "Ligação sobre o pedido", status: "Pendente", descricao: "Combinou retorno na sexta." };
const FORMATO_DE_INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

interface Montado {
  readonly p: Palco;
  readonly crm: CrmFalso;
}

/** O palco com o CRM falso e os clientes 9201 a 9208. O relógio do CRM é o do palco. */
async function subir(): Promise<Montado> {
  let p: Palco | null = null;
  const falso = iniciarCrmFalso({ agora: () => Date.parse(p === null ? new Date().toISOString() : p.bancada.ambiente.agora()) });
  crm = falso;
  p = await subirPalco({ crmRecurso: falso.recurso, crmClientId: falso.clientId });
  palco = p;
  cadastrarClientes(falso);
  return { p, crm: falso };
}

async function conectarCrm({ p, crm: falso }: Montado): Promise<void> {
  const eventos = await p.eventosDoPainel();
  const inicio = await p.painel("/oauth/crm/iniciar");
  const destino = inicio.headers.get("location");
  // A resposta entra no erro: sem ela, a falha que só aparece com a suíte inteira não diz por que o login não abriu.
  if (destino === null) throw new Error(`o painel não abriu o login do CRM: ${inicio.status} ${(await inicio.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300)}`);
  await p.cru(`/oauth/crm/retorno?${await falso.autorizar(destino)}`, { headers: { "Sec-Fetch-Site": "cross-site" } });
  await eventos.ate((e: EstadoPainel) => e.conectores.crm.estado.fase === "conectado", "CRM conectado");
}

async function subirConectado(): Promise<Montado> {
  const montado = await subir();
  await conectarCrm(montado);
  return montado;
}

const propor = (p: Palco, dadosDaTool: Record<string, unknown> = ATENDIMENTO, extra: { tool?: string; id?: string } = {}) =>
  envelope<Visto>(p.agente("/api/escritas", corpo({ tool: extra.tool ?? "registrar_atendimento", dados: dadosDaTool, ...(extra.id === undefined ? {} : { id: extra.id }) })));

async function proporOk(p: Palco, dadosDaTool?: Record<string, unknown>, extra?: { tool?: string; id?: string }): Promise<Visto> {
  const lido = await propor(p, dadosDaTool, extra);
  if (!lido.ok) throw new Error(`propor falhou: ${JSON.stringify(lido.erro)}`);
  return lido.dados;
}

const decidir = (p: Palco, quem: "painel" | "agente", id: string, acao: string, valor?: unknown) => envelope<Visto>(p[quem](`/api/escritas/${id}/${acao}`, corpo(valor)));
const ver = (p: Palco, quem: "painel" | "agente", id: string) => dados<Visto>(p[quem](`/api/escritas/${id}`));
const aprovar = (p: Palco, c: Pick<Visto, "id" | "hash" | "versao">) => decidir(p, "painel", c.id, "aprovar", { hash: c.hash, versao: c.versao });
const lista = (p: Palco, quem: "painel" | "agente" = "painel", filtro = "") => dados<{ escritas: Resumo[] }>(p[quem](`/api/escritas${filtro}`)).then((r) => r.escritas);
const chamadasDoCrm = (falso: CrmFalso, nome: string) => falso.registro().chamadasDeFerramenta.filter((c) => c.nome === nome).length;

describe("acesso às rotas da fila", () => {

  test("ação fora da lista e id que não existe respondem nao_encontrado", async () => {
    const { p } = await subirConectado();
    const c = await proporOk(p);
    expect(erroDe(await decidir(p, "painel", c.id, "voar", { hash: c.hash, versao: 1 }))).toMatchObject({ codigo: "nao_encontrado" });
    expect(erroDe(await decidir(p, "agente", c.id, "voar"))).toMatchObject({ codigo: "nao_encontrado" });
    expect(erroDe(await envelope(p.agente("/api/escritas/nao-existe")))).toMatchObject({ codigo: "nao_encontrado" });
    expect(erroDe(await envelope(p.painel("/api/escritas/nao-existe")))).toMatchObject({ codigo: "nao_encontrado" });
    expect(erroDe(await decidir(p, "painel", "nao-existe", "aprovar", { hash: c.hash, versao: 1 }))).toMatchObject({ codigo: "nao_encontrado" });
    expect(erroDe(await decidir(p, "agente", "nao-existe", "retirar"))).toMatchObject({ codigo: "nao_encontrado" });
  });
});

describe("propor", () => {
  test("com o CRM conectado: nome e cidade do CRM no cartão, uma chamada de ver_cliente; repetir o id devolve o mesmo cartão sem outra chamada", async () => {
    const { p, crm: falso } = await subirConectado();
    const id = "5f0c1c7e-7b0e-4a55-9a53-0d6f1f1f0a01";
    const antes = chamadasDoCrm(falso, "ver_cliente");
    const c = await proporOk(p, ATENDIMENTO, { id });
    expect(chamadasDoCrm(falso, "ver_cliente") - antes).toBe(1);
    expect(c).toMatchObject({
      id,
      tool: "registrar_atendimento",
      estado: "rascunho",
      versao: 1,
      cliente: { id: 9201, conferido: true, nome: "CANARIO Cliente 9201", cidade: "Curitiba" },
      confiraOCliente: false,
      confiraOTexto: false,
      erro: null,
      recibo: null,
      dados: ATENDIMENTO,
      sinais: {},
      compromisso: null,
    });
    expect(c.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(c.criadaEm).toMatch(FORMATO_DE_INSTANTE);
    expect(c.atualizadaEm).toBe(c.criadaEm);
    expect(c).not.toHaveProperty("decisoes");

    const repetido = await proporOk(p, ATENDIMENTO, { id });
    expect(repetido).toEqual(c);
    expect(chamadasDoCrm(falso, "ver_cliente") - antes).toBe(1);
    expect(await lista(p)).toHaveLength(1);
  });

  test("o id de um cartão com outro conteúdo ou outra tool responde conflito_da_escrita com o cartão que existe, e nada muda", async () => {
    const { p, crm: falso } = await subirConectado();
    const id = "5f0c1c7e-7b0e-4a55-9a53-0d6f1f1f0a02";
    const c = await proporOk(p, ATENDIMENTO, { id });
    const antes = chamadasDoCrm(falso, "ver_cliente");
    const outros: [Record<string, unknown>, string][] = [
      [{ cliente_id: 9202, assunto: "Outro texto", status: "Concluído" }, "registrar_atendimento"],
      [{ titulo: "Visita ao CANARIO Cliente", inicio: "2026-11-16 09:00", cliente_id: 9201, tipo: "client" }, "criar_compromisso"],
    ];
    for (const [dadosDaTool, tool] of outros) {
      const lido = await propor(p, dadosDaTool, { id, tool });
      expect(lido.ok).toBe(false);
      if (lido.ok) continue;
      expect(lido.erro).toMatchObject({ codigo: "conflito_da_escrita", atual: { id, hash: c.hash, versao: 1, dados: ATENDIMENTO } });
      expect(lido.erro.mensagem).toContain("sem `--id`");
    }
    expect(chamadasDoCrm(falso, "ver_cliente")).toBe(antes);
    expect(await ver(p, "agente", id)).toEqual(c);
    expect(await lista(p)).toHaveLength(1);
  });

  test("depois que o vendedor edita, repetir a proposta original devolve o cartão editado", async () => {
    const { p } = await subirConectado();
    const id = "5f0c1c7e-7b0e-4a55-9a53-0d6f1f1f0a03";
    const c = await proporOk(p, ATENDIMENTO, { id });
    const editado = await decidir(p, "painel", id, "editar", { hash: c.hash, versao: 1, campos: { assunto: "Assunto do vendedor" } });
    if (!editado.ok) throw new Error(JSON.stringify(editado.erro));
    const repetido = await proporOk(p, ATENDIMENTO, { id });
    expect(repetido).toMatchObject({ id, versao: 2, hash: editado.dados.hash });
    expect(repetido.dados).toMatchObject({ assunto: "Assunto do vendedor" });
  });

  test("cliente que o CRM não acha: crm_nao_encontrado, e a lista continua vazia", async () => {
    const { p } = await subirConectado();
    const lido = await propor(p, { ...ATENDIMENTO, cliente_id: 999_999 });
    expect(lido.status).toBe(404);
    expect(erroDe(lido)).toMatchObject({ codigo: "crm_nao_encontrado" });
    expect(await lista(p)).toEqual([]);
    expect(await lista(p, "agente")).toEqual([]);
  });
});

describe("conferência do cliente e aprovação", () => {
  test("sem CRM o cartão entra por conferir e o portão recusa; conectado, aprovar devolve o conflito com nome e cidade; aprovar de novo grava", async () => {
    const montado = await subir();
    const { p, crm: falso } = montado;
    const c = await proporOk(p);
    expect(c.cliente).toEqual({ id: 9201, conferido: false });

    const sem = await aprovar(p, c);
    expect(sem.status).toBe(409);
    expect(erroDe(sem)).toMatchObject({ codigo: "crm_desconectado" });
    expect(await ver(p, "painel", c.id)).toMatchObject({ estado: "rascunho", versao: 1, cliente: { conferido: false }, decisoes: [] });

    await conectarCrm(montado);
    // O CRM conectado que não consegue conferir o cliente: o cartão continua por conferir.
    falso.botoes.ferramentasForaDoAr.add("ver_cliente");
    const semConferir = await aprovar(p, c);
    expect(semConferir.status).toBe(409);
    expect(erroDe(semConferir)).toMatchObject({ codigo: "cliente_por_conferir", mensagem: "A Secretária ainda não conferiu este cliente no CRM." });
    expect(erroDe(semConferir)?.atual).toMatchObject({ id: c.id, estado: "rascunho", versao: 1 });
    falso.botoes.ferramentasForaDoAr.clear();

    const conferindo = await aprovar(p, c);
    expect(conferindo.status).toBe(409);
    expect(erroDe(conferindo)).toMatchObject({ codigo: "conflito_da_escrita", mensagem: "Este cartão mudou desde que você o abriu." });
    const atual = erroDe(conferindo)?.atual;
    expect(atual).toMatchObject({ id: c.id, estado: "rascunho", versao: 2, hash: c.hash, cliente: { id: 9201, conferido: true, nome: "CANARIO Cliente 9201", cidade: "Curitiba" } });
    // Aprovar nunca confere e aprova no mesmo pedido.
    expect(atual?.decisoes).toEqual([]);
    expect(falso.dados.gravados).toEqual([]);

    const gravado = await aprovar(p, { id: c.id, hash: atual?.hash ?? null, versao: atual?.versao ?? 0 });
    expect(gravado).toMatchObject({ ok: true, dados: { estado: "gravado", versao: 5, recibo: { id: 70_001 } } });
    const final = await ver(p, "painel", c.id);
    expect(final.decisoes).toEqual([{ acao: "aprovou", hash: c.hash ?? "", em: expect.stringMatching(FORMATO_DE_INSTANTE) as unknown as string }]);
    expect(falso.dados.gravados).toHaveLength(1);
  });

  test("cliente que sumiu do CRM no meio do caminho: aprovar responde crm_nao_encontrado e o cartão fica como estava", async () => {
    const montado = await subir();
    const { p, crm: falso } = montado;
    const c = await proporOk(p);
    await conectarCrm(montado);
    falso.dados.carteira.splice(0, falso.dados.carteira.length, clienteFalso(9202, null));
    const lido = await aprovar(p, c);
    expect(erroDe(lido)).toMatchObject({ codigo: "crm_nao_encontrado" });
    expect(await ver(p, "painel", c.id)).toMatchObject({ estado: "rascunho", versao: 1, cliente: { conferido: false } });
  });
});

describe("editar, descartar e retirar", () => {

  test("editar recusa campo fora da lista, campo obrigatório vazio e edição que não muda nada", async () => {
    const { p } = await subirConectado();
    const c = await proporOk(p);
    for (const campos of [{ status: "Concluído" }, { assunto: "  " }, {}, { assunto: ATENDIMENTO.assunto }, { assunto: "a\nb" }]) {
      const lido = await decidir(p, "painel", c.id, "editar", { hash: c.hash, versao: 1, campos });
      expect([JSON.stringify(campos), lido.status, erroDe(lido)?.codigo]).toEqual([JSON.stringify(campos), 400, "entrada_invalida"]);
    }
    expect(await ver(p, "painel", c.id)).toMatchObject({ versao: 1, hash: c.hash });
  });
});

describe("marca confira o cliente", () => {

  test("vale mesmo sem CRM conectado", async () => {
    const montado = await subir();
    const { p } = montado;
    p.bancada.avancar(Date.parse(ALVO) - Date.now());
    await conectarCrm(montado);
    await conectarWhatsappNoPalco(p, cenario());
    await dados(p.painel("/api/sincronizar", { method: "POST" }));
    await dados(p.painel("/api/conectores/crm/desconectar", { method: "POST" }));
    const c = await proporOk(p);
    expect(c).toMatchObject({ confiraOCliente: true, cliente: { id: 9201, conferido: false } });
  });
});

describe("a agenda depois de um compromisso aprovado", () => {
  const compromissoDeHoje = (p: Palco) => ({ titulo: "CANARIO Visita nova", inicio: `${diaEm(p.bancada.ambiente.agora())} 12:00` });
  const titulosDeHoje = async (p: Palco) => (await dados<MeuDia>(p.painel("/api/meu-dia"))).compromissos_de_hoje.itens.map((item) => String(item.titulo));

  /** Segura só a `minha_agenda` no CRM falso. `chegou` resolve quando ela chega; `soltar` a deixa responder. */
  function segurarAAgenda(falso: CrmFalso, ateSoltar = true): { readonly chegou: Promise<void>; soltar(): void } {
    let liberar: () => void = () => {};
    let avisar: () => void = () => {};
    const chegou = new Promise<void>((resolver) => (avisar = resolver));
    falso.botoes.aoChamar = (nome) => {
      if (nome !== "minha_agenda") return;
      if (ateSoltar) falso.botoes.segurar = new Promise<void>((resolver) => (liberar = resolver));
      avisar();
    };
    return {
      chegou,
      soltar() {
        falso.botoes.aoChamar = null;
        falso.botoes.segurar = null;
        liberar();
      },
    };
  }

  test("criar_compromisso gravado relê só a agenda, sem segurar a resposta do aprovar, e o Meu dia recarrega com o compromisso", async () => {
    const m = await subirConectado();
    await dados(m.p.agente("/api/sincronizar", { method: "POST" }));
    expect(await titulosDeHoje(m.p)).not.toContain("CANARIO Visita nova");
    const c = await proporOk(m.p, compromissoDeHoje(m.p), { tool: "criar_compromisso" });
    const antes = m.crm.registro().chamadasDeFerramenta.length;
    const eventos = await m.p.eventosDoPainel();
    await eventos.ateTexto("event: estado", "o retrato inicial");
    const agenda = segurarAAgenda(m.crm);

    expect(await aprovar(m.p, c)).toMatchObject({ ok: true, dados: { estado: "gravado" } });
    await agenda.chegou;
    expect(m.crm.registro().chamadasDeFerramenta.slice(antes).map((chamada) => chamada.nome)).toEqual(["criar_compromisso", "minha_agenda"]);
    expect(await titulosDeHoje(m.p)).not.toContain("CANARIO Visita nova");
    agenda.soltar();
    await eventos.ateTexto("event: tarefas", "os dois avisos do aprovar e o da agenda relida", 3);
    expect(await titulosDeHoje(m.p)).toContain("CANARIO Visita nova");
    expect(eventos.textos.join("")).not.toContain("event: sincronizacao");
    eventos.fechar();
  });

  test("a releitura que falha guarda a agenda anterior e não avisa nada ao vendedor", async () => {
    const m = await subirConectado();
    await dados(m.p.agente("/api/sincronizar", { method: "POST" }));
    const antes = (await dados<MeuDia>(m.p.painel("/api/meu-dia"))).compromissos_de_hoje;
    const c = await proporOk(m.p, compromissoDeHoje(m.p), { tool: "criar_compromisso" });
    m.crm.botoes.ferramentasForaDoAr.add("minha_agenda");
    const eventos = await m.p.eventosDoPainel();
    await eventos.ateTexto("event: estado", "o retrato inicial");
    const agenda = segurarAAgenda(m.crm, false);

    expect(await aprovar(m.p, c)).toMatchObject({ ok: true, dados: { estado: "gravado", erro: null } });
    await agenda.chegou;
    agenda.soltar();
    await Bun.sleep(300);
    expect((await dados<MeuDia>(m.p.painel("/api/meu-dia"))).compromissos_de_hoje).toEqual(antes);
    expect(eventos.textos.join("").split("event: tarefas").length - 1).toBe(2);
    eventos.fechar();
  });
});

describe("uma gravação no CRM por vez, no servidor inteiro", () => {
  const COMPROMISSO_SEM_CLIENTE = (titulo: string): Escrita => ({ tool: "criar_compromisso", dados: { titulo, inicio: "2026-11-16 09:00" } });
  let bancada: Bancada | null = null;

  afterEach(async () => {
    await bancada?.limpar();
    bancada = null;
  });

  /** Um aprovar sem servidor: as rotas de verdade, o banco da bancada e uma gravação que o teste resolve. */
  function montar() {
    const b = montarBancada();
    bancada = b;
    const chamadas: { escrita: Escrita; resolver: (d: DesfechoDaGravacao) => void }[] = [];
    const esperando: { n: number; avisar: () => void }[] = [];
    /** Resolve quando o CRM já recebeu a chamada de índice `n`. Não é espera por tempo. */
    const chegou = (n: number): Promise<void> =>
      chamadas.length > n ? Promise.resolve() : new Promise<void>((resolver) => esperando.push({ n, avisar: resolver }));
    const avisos: string[] = [];
    const conectado = { fase: "conectado", conexaoExpiraEm: b.ambiente.agora(), verificadoEm: b.ambiente.agora(), ferramentas: 18 };
    const rotas = montarRotasDeEscritas({
      banco: b.banco,
      aplicador: { recusaDuranteAAtualizacao: () => null },
      conectores: {
        estado: () => ({ crm: conectado }) as unknown as RetratoDosConectores,
        conferirCliente: async () => ({ tipo: "nao_conferido", motivo: "crm_desconectado" }),
        relerAgenda: async () => ({ fonte: "agenda", situacao: "pulada", motivo: "crm_desconectado" }),
        gravarNoCrm(escrita) {
          return new Promise<DesfechoDaGravacao>((resolver) => {
            chamadas.push({ escrita, resolver });
            for (const espera of esperando.filter((e) => e.n < chamadas.length)) espera.avisar();
          });
        },
      },
      publicador: { tarefasMudaram: () => void avisos.push("tarefas") } as unknown as Publicador,
      // Aprovar não lê trecho de conversa: só propor com origem lê.
      lerTrecho: async () => {
        throw new Error("aprovar não lê trecho");
      },
      agora: b.ambiente.agora,
    });
    const rota = rotas.find((r) => r.metodo === "POST" && r.caminho === "/api/escritas/:id/:acao");
    if (rota === undefined) throw new Error("sem a rota de decidir");

    function cartao(id: string, titulo: string): CartaoDaEscrita {
      const novo = novoCartao({ id, escrita: COMPROMISSO_SEM_CLIENTE(titulo), cliente: null, confiraOCliente: false, agora: b.ambiente.agora() });
      inserirCartao(b.banco, novo);
      return novo;
    }
    const aprovarNaRota = async (c: CartaoDaEscrita): Promise<{ status: number; corpo: { ok: boolean; dados?: Visto; erro?: { codigo: string } } }> => {
      const url = `http://127.0.0.1/api/escritas/${c.id}/aprovar`;
      const req = new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hash: c.hash, versao: c.versao }) });
      const resposta = await rota.tratar({ req, url: new URL(url), chamador: "painel", parametros: { id: c.id, acao: "aprovar" }, server: { timeout: () => {} } as unknown as Server<unknown> });
      return { status: resposta.status, corpo: (await resposta.json()) as never };
    };
    const estado = (id: string) => lerCartao(b.banco, id)?.estado;
    return { chamadas, chegou, avisos, cartao, aprovarNaRota, estado, banco: b.banco };
  }

  test("o fecho que falha com o servidor de pé deixa o cartão em falhou_incerto, no bloco Aprovar, e não em gravando até o próximo boot", async () => {
    const { chamadas, chegou, cartao, aprovarNaRota, banco } = montar();
    const a = cartao("a", "CANARIO A");
    const resposta = aprovarNaRota(a);
    await chegou(0);
    banco.sqlite.run("CREATE TEMP TRIGGER fecho_falha BEFORE UPDATE ON escrita_crm WHEN NEW.estado = 'gravado' BEGIN SELECT RAISE(ABORT, 'disco cheio'); END");
    chamadas[0]?.resolver({ tipo: "gravou", recibo: { id: 1, link: null } });
    const respondida = await resposta;
    expect([respondida.status, respondida.corpo.dados?.estado, respondida.corpo.dados?.erro?.codigo]).toEqual([200, "falhou_incerto", "escrita_interrompida"]);
    const depois = lerCartao(banco, "a");
    expect(depois).toMatchObject({ estado: "falhou_incerto", erro: { codigo: "escrita_interrompida", detalhe: null }, recibo: null });
    expect(escolherParaAprovar(depois === null ? [] : [depois]).map((c) => c.id)).toEqual(["a"]);
  });
});
