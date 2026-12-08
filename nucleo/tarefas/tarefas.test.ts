import { describe, expect, test } from "bun:test";
import { SEM_CONVERSAS, SEM_EMAIL, diaEm, textoExterno, type Dia, type Instante, type RetratoDosConectores } from "../dominio";
import {
  conversasTratadas,
  criarTarefa,
  decidir,
  lerComando,
  lerCriacao,
  montarMeuDia,
  todosOsIgnorados,
  type AcaoDaTarefa,
  type Comando,
  type Contexto,
  type EstadoDaTarefa,
  type Papel,
  type Tarefa,
} from "./index";

const AGORA = "2026-11-11T15:00:00.000Z" as Instante;
const HOJE = "2026-11-11" as Dia;

function contexto(papel: Papel, agora: Instante = AGORA): Contexto {
  let n = 0;
  return { papel, agora, hoje: diaEm(agora), novoId: () => `nova-${(n += 1)}` };
}

function tarefa(campos: Partial<Tarefa> = {}): Tarefa {
  return {
    id: "t1",
    titulo: "Ligar",
    clienteId: null,
    clienteNome: null,
    clienteConferido: false,
    propostaCodigo: null,
    venceEm: null,
    estado: "aberta",
    origem: "vendedor",
    versao: 3,
    criadaEm: "2026-11-01T12:00:00.000Z" as Instante,
    atualizadaEm: "2026-11-01T12:00:00.000Z" as Instante,
    conversa: null,
    ...campos,
  };
}

const COMANDOS: { readonly [A in AcaoDaTarefa]: Comando } = {
  concluir: { acao: "concluir", versao: 3 },
  adiar: { acao: "adiar", versao: 3, para: "2026-11-20" as Dia },
  descartar: { acao: "descartar", versao: 3 },
  reabrir: { acao: "reabrir", versao: 3 },
  anotar: { acao: "anotar", texto: "falei com ele" },
};

type Esperado = EstadoDaTarefa | "mesma" | "so_no_painel" | "estado_da_tarefa";

/** Ação × estado de partida × papel. "mesma" é a nota que não muda a linha. */
const TABELA: readonly (readonly [AcaoDaTarefa, EstadoDaTarefa, Papel, Esperado])[] = [
  ["concluir", "aberta", "painel", "concluida"],
  ["concluir", "aberta", "agente", "concluida"],
  ["concluir", "concluida", "painel", "estado_da_tarefa"],
  ["concluir", "concluida", "agente", "estado_da_tarefa"],
  ["concluir", "descartada", "agente", "estado_da_tarefa"],
  ["adiar", "aberta", "painel", "aberta"],
  ["adiar", "aberta", "agente", "aberta"],
  ["adiar", "concluida", "agente", "estado_da_tarefa"],
  ["adiar", "descartada", "painel", "estado_da_tarefa"],
  ["descartar", "aberta", "painel", "descartada"],
  ["descartar", "aberta", "agente", "descartada"],
  ["descartar", "concluida", "agente", "estado_da_tarefa"],
  ["reabrir", "concluida", "painel", "aberta"],
  ["reabrir", "descartada", "painel", "aberta"],
  ["reabrir", "aberta", "painel", "estado_da_tarefa"],
  ["reabrir", "concluida", "agente", "so_no_painel"],
  ["reabrir", "descartada", "agente", "so_no_painel"],
  ["anotar", "aberta", "agente", "mesma"],
  ["anotar", "aberta", "painel", "mesma"],
  ["anotar", "concluida", "painel", "mesma"],
  ["anotar", "concluida", "agente", "estado_da_tarefa"],
  ["anotar", "descartada", "agente", "estado_da_tarefa"],
];

describe("regras da tarefa", () => {
  test.each(TABELA)("%s numa tarefa %s pelo %s dá %s", (acao, estado, papel, esperado) => {
    const atual = tarefa({ estado });
    const resultado = decidir(atual, COMANDOS[acao], contexto(papel));
    if (esperado === "so_no_painel" || esperado === "estado_da_tarefa") {
      expect(resultado.ok ? "ok" : resultado.erro.codigo).toBe(esperado);
      return;
    }
    if (!resultado.ok) throw new Error(`esperava ok, veio ${resultado.erro.codigo}`);
    if (esperado === "mesma") {
      expect(resultado.dados.tarefa).toBeNull();
      expect(resultado.dados.notas).toHaveLength(1);
      return;
    }
    expect(resultado.dados.tarefa).toMatchObject({ estado: esperado, versao: 4, atualizadaEm: AGORA });
  });

  test("a recusa por estado traz a tarefa atual, para quem chamou recarregar", () => {
    const atual = tarefa({ estado: "concluida" });
    const resultado = decidir(atual, COMANDOS.adiar, contexto("agente"));
    expect(resultado.ok ? null : resultado.erro.atual).toEqual(atual);
  });

  test("o agente que tenta reabrir recebe so_no_painel mesmo com versão velha", () => {
    const resultado = decidir(tarefa({ estado: "concluida" }), { acao: "reabrir", versao: 1 }, contexto("agente"));
    expect(resultado.ok ? "ok" : resultado.erro.codigo).toBe("so_no_painel");
  });

  test("concluir com próximo passo cria a seguinte com o cliente e a data, e sem data fica sem data", () => {
    const atual = tarefa({ clienteId: "c-9", clienteNome: "Cliente Canário", propostaCodigo: "P-1", venceEm: "2026-11-05" as Dia });
    const comData = decidir(atual, { acao: "concluir", versao: 3, proximoPasso: "Mandar proposta", venceEm: "2026-11-14" as Dia }, contexto("painel"));
    if (!comData.ok) throw new Error(comData.erro.codigo);
    expect(comData.dados.seguinte).toMatchObject({
      id: "nova-1",
      titulo: "Mandar proposta",
      clienteId: "c-9",
      clienteNome: "Cliente Canário",
      propostaCodigo: "P-1",
      venceEm: "2026-11-14",
      estado: "aberta",
      origem: "vendedor",
      versao: 1,
    });
    expect(comData.dados.notas).toEqual([
      { tarefaId: "t1", texto: "Tarefa concluída.", autor: "vendedor", proximoPasso: "Mandar proposta", criadaEm: AGORA },
    ]);

    const semData = decidir(atual, { acao: "concluir", versao: 3, proximoPasso: "Ligar" }, contexto("painel"));
    expect(semData.ok && semData.dados.seguinte?.venceEm).toBeNull();
  });

  test("adiar para antes de hoje é recusado; para hoje passa", () => {
    expect(decidir(tarefa(), { acao: "adiar", versao: 3, para: "2026-11-10" as Dia }, contexto("painel")).ok).toBe(false);
    expect(decidir(tarefa(), { acao: "adiar", versao: 3, para: HOJE }, contexto("painel")).ok).toBe(true);
  });

  test("criar sem data não inventa prazo, e a origem segue o papel", () => {
    expect(criarTarefa({ titulo: "Ligar" }, contexto("agente")).tarefa).toMatchObject({ venceEm: null, origem: "agente", versao: 1 });
    expect(criarTarefa({ titulo: "Ligar" }, contexto("painel")).tarefa?.origem).toBe("vendedor");
  });
});

const CONECTORES_PARADOS: RetratoDosConectores = {
  whatsapp: { fase: "desconectado" },
  crm: { fase: "desconectado" },
  email: { pulado: false, contas: [] },
};

describe("Meu dia", () => {

  test("a idade de cada fonte sai da última leitura do conector conectado", () => {
    const conectores: RetratoDosConectores = {
      ...CONECTORES_PARADOS,
      crm: { fase: "conectado", conexaoExpiraEm: AGORA, verificadoEm: "2026-11-11T14:30:00.000Z" as Instante, ferramentas: null },
    };
    const dia = montarMeuDia([], conectores, AGORA, HOJE);
    expect(dia.fontes as unknown[]).toEqual([
      { fonte: "tarefas", lidaEm: AGORA, idadeMin: 0 },
      { fonte: "whatsapp", lidaEm: null, idadeMin: null },
      { fonte: "crm", lidaEm: "2026-11-11T14:30:00.000Z", idadeMin: 30 },
    ]);
  });
});

describe("entrada na borda", () => {

  test("título vira uma linha de texto puro, sem caractere de controle", () => {
    const lido = lerCriacao({ titulo: "  Ligar\npara\u0007 a\tobra  " }, "painel");
    expect(lido.ok && lido.valor.tarefa.titulo).toBe("Ligar para a obra");
    const nota = lerComando("anotar", { texto: "linha 1\r\nlinha 2\u0000" });
    expect(nota.ok && nota.valor).toEqual({ acao: "anotar", texto: "linha 1\nlinha 2" });
  });

  test("recusa título vazio, campo a mais, data que não existe e versão que não é inteiro", () => {
    expect(lerCriacao({ titulo: "   " }, "painel").ok).toBe(false);
    expect(lerCriacao({ titulo: "x", estado: "concluida" }, "painel").ok).toBe(false);
    expect(lerCriacao({ titulo: "x", venceEm: "2026-02-30" }, "painel").ok).toBe(false);
    expect(lerComando("adiar", { versao: 1.5, para: "2026-11-20" }).ok).toBe(false);
    expect(lerComando("reabrir", {}).ok).toBe(false);
  });
});

describe("conversas tratadas por tarefa concluída", () => {
  const ate = (hora: string) => `2026-11-11T${hora}:00.000Z` as Instante;
  const ligada = (id: string, estado: EstadoDaTarefa, canal: "whatsapp" | "email", chave: string, hora: string) => tarefa({ id, estado, conversa: { canal, chave, ate: ate(hora) } });

  test("só a concluída conta, a maior entre as concluídas vence, e cada canal fica no seu", () => {
    const tarefas = [
      ligada("a", "concluida", "whatsapp", "+5541999990001", "10:00"),
      ligada("b", "concluida", "whatsapp", "+5541999990001", "12:00"),
      ligada("c", "aberta", "whatsapp", "+5541999990001", "14:00"),
      ligada("d", "descartada", "whatsapp", "+5541999990002", "14:00"),
      ligada("e", "concluida", "email", "e-0123456789abcdef", "09:00"),
      tarefa({ id: "f", estado: "concluida" }),
    ];
    expect([...conversasTratadas(tarefas, "whatsapp")]).toEqual([["+5541999990001", ate("12:00")]]);
    expect([...conversasTratadas(tarefas, "email")]).toEqual([["e-0123456789abcdef", ate("09:00")]]);
  });
});

describe("tudo o que saiu do Meu dia, para o painel", () => {
  test("junta proposta, cliente e conversa dos dois canais, de quem for, das que voltam antes para as que voltam depois", () => {
    const ate = (dia: string) => dia as Dia;
    const conversa = (id: string, quem: "vendedor" | "agente", motivo: string | null, dia: string) => ({ tipo: "conversa" as const, id, nome: textoExterno(id), quem, motivo, ate: ate(dia) });
    const lista = todosOsIgnorados(
      [
        { tipo: "proposta", id: 7004, nome: textoExterno("Cliente da proposta"), codigo: textoExterno("7004/26"), quem: "vendedor", motivo: null, ate: ate("2026-11-18") },
        { tipo: "cliente", id: 8002, nome: textoExterno("Cliente 8002"), codigo: null, quem: "agente", motivo: "Está em obra.", ate: ate("2026-11-17") },
      ],
      { ...SEM_CONVERSAS, ignoradas: [conversa("+5511900000001", "vendedor", null, "2026-11-18")], email: { ...SEM_EMAIL, ignoradas: [conversa("e-0123456789abcdef", "agente", "Pediu para esperar.", "2026-11-16")] } },
    );
    expect(lista.map((item) => [item.tipo, "canal" in item ? item.canal : null, item.id, item.quem, item.motivo, item.ate])).toEqual([
      ["conversa", "email", "e-0123456789abcdef", "agente", "Pediu para esperar.", "2026-11-16"],
      ["cliente", null, 8002, "agente", "Está em obra.", "2026-11-17"],
      ["conversa", "whatsapp", "+5511900000001", "vendedor", null, "2026-11-18"],
      ["proposta", null, 7004, "vendedor", null, "2026-11-18"],
    ]);
  });
});
