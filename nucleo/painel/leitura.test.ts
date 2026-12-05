import { describe, expect, test } from "bun:test";
import type { AndamentoDaSincronizacao } from "../conectores";
import type { Dia, EstadoPainel, Instante, RetratoDosConectores } from "../dominio";
import { montarMeuDia, type MeuDiaDoPainel } from "../tarefas";
import { montarCena } from "./dev/cenas";
import { fontesDaLeitura, seloDaLeitura } from "./leitura";
import { SINCRONIZACAO_PARADA, reduzirSincronizacao } from "./meu-dia";

const agora = new Date("2026-11-14T12:00:00Z");
const AGORA = agora.toISOString() as Instante;
const HOJE = "2026-11-14" as Dia;

function minutosAntes(n: number): Instante {
  return new Date(agora.getTime() - n * 60_000).toISOString() as Instante;
}

function cena(nome: string): EstadoPainel {
  return montarCena(nome, agora)!;
}

/**
 * O dia de uma cena, com as conversas do WhatsApp lidas há 5 min e cada conta de e-mail há 12 min; com `crmHa`, os três
 * blocos do CRM lidos há tantos minutos, a agenda um pouco depois.
 */
function diaDe(estado: EstadoPainel, crmHa: number | null = null): MeuDiaDoPainel {
  const retrato: RetratoDosConectores = { whatsapp: estado.conectores.whatsapp.estado, crm: estado.conectores.crm.estado, email: { pulado: estado.email.pulado, contas: estado.email.contas } };
  const dia = montarMeuDia([], retrato, AGORA, HOJE);
  const comConversas = {
    ...dia,
    responder: { ...dia.responder, lido_em: minutosAntes(5), email: { ...dia.responder.email, lido_em: minutosAntes(12) } },
    todos_os_ignorados: [],
    email_lido_em_por_conta: Object.fromEntries(estado.email.contas.map((conta) => [conta.id, minutosAntes(12)])),
  };
  if (crmHa === null) return comConversas;
  return {
    ...comConversas,
    compromissos_de_hoje: { ...dia.compromissos_de_hoje, lido_em: minutosAntes(crmHa - 2), motivo: "sem_itens" },
    propostas_abertas: { ...dia.propostas_abertas, lido_em: minutosAntes(crmHa), motivo: "sem_itens" },
    clientes_sem_atendimento: { ...dia.clientes_sem_atendimento, lido_em: minutosAntes(crmHa), motivo: "sem_itens" },
  };
}

const RODADA: AndamentoDaSincronizacao[] = [
  { id: "r1", etapa: "comecou", fontes: ["agenda", "propostas", "carteira", "conversas", "email"] },
  { id: "r1", etapa: "fonte", fonte: "agenda", situacao: "lendo" },
];

describe("selo da leitura", () => {
  test("parado, diz há quanto tempo o CRM foi lido, pela leitura mais velha", () => {
    expect(seloDaLeitura(diaDe(cena("tudo-conectado"), 7), SINCRONIZACAO_PARADA, false)).toEqual({ tom: "ok", texto: "CRM há 7 min", rodando: false, crmFalhou: false });
  });

  test("sem leitura do CRM, diz por quê, em atenção", () => {
    expect(seloDaLeitura(diaDe(cena("tudo-conectado")), SINCRONIZACAO_PARADA, false)).toMatchObject({ tom: "atencao", texto: "CRM não sincronizado" });
  });

  test("numa rodada, diz a fonte que está lendo; antes do primeiro passo, só Sincronizando", () => {
    const rodando = RODADA.reduce(reduzirSincronizacao, SINCRONIZACAO_PARADA);
    expect(seloDaLeitura(diaDe(cena("tudo-conectado"), 7), rodando, false)).toMatchObject({ texto: "Sincronizando agenda", rodando: true });
    expect(seloDaLeitura(diaDe(cena("tudo-conectado"), 7), SINCRONIZACAO_PARADA, true)).toMatchObject({ texto: "Sincronizando", rodando: true });
  });

  test("a rodada em que o CRM falhou deixa o selo em CRM sem resposta, até a próxima ler", () => {
    const falhou = [...RODADA, { id: "r1", etapa: "fonte", fonte: "agenda", situacao: "falhou" }, { id: "r1", etapa: "terminou" }] as AndamentoDaSincronizacao[];
    const depois = falhou.reduce(reduzirSincronizacao, SINCRONIZACAO_PARADA);
    expect(seloDaLeitura(diaDe(cena("tudo-conectado"), 7), depois, false)).toEqual({ tom: "atencao", texto: "CRM sem resposta", rodando: false, crmFalhou: true });
    const leu = [{ id: "r2", etapa: "comecou", fontes: ["agenda"] }, { id: "r2", etapa: "fonte", fonte: "agenda", situacao: "leu" }, { id: "r2", etapa: "terminou" }] as AndamentoDaSincronizacao[];
    expect(leu.reduce(reduzirSincronizacao, depois)).toEqual(SINCRONIZACAO_PARADA);
  });
});

describe("idade de cada fonte", () => {
  test("os três blocos do CRM com a idade de cada um, o WhatsApp, cada conta de e-mail pelo rótulo e o que fica nesta máquina", () => {
    const estado = cena("email-uma-em-atencao");
    expect(fontesDaLeitura(diaDe(estado, 9), estado, agora).map(({ nome, detalhe }) => [nome, detalhe])).toEqual([
      ["Agenda de hoje", "CRM · há 7 min"],
      ["Propostas abertas", "CRM · há 9 min"],
      ["Sem atendimento", "CRM · há 9 min"],
      ["WhatsApp", "há 5 min"],
      ["E-mail Profills", "precisa de atenção"],
      ["E-mail Pessoal", "há 12 min"],
      ["Tarefas e fila de aprovação", "ficam nesta máquina"],
    ]);
  });

  describe("cada conta de e-mail conectada com a idade da própria leitura", () => {
    const estado = cena("email-duas-conectadas");
    const [profills, pessoal] = estado.email.contas.map((conta) => conta.id);
    /** O dia como o servidor manda: o bloco com a conta lida há mais tempo, e a leitura de cada conta à parte. */
    const comLeituras = (porConta: Record<string, Instante>) => {
      const lidas = Object.values(porConta);
      const maisVelha = lidas.reduce<Instante | null>((velha, lida) => (velha === null || lida < velha ? lida : velha), null);
      const dia = diaDe(estado);
      return { ...dia, responder: { ...dia.responder, email: { ...dia.responder.email, lido_em: maisVelha, contas_lidas: lidas.length } }, email_lido_em_por_conta: porConta };
    };
    const emails = (dia: MeuDiaDoPainel) => fontesDaLeitura(dia, estado, agora).filter((fonte) => fonte.chave.startsWith("email:")).map(({ nome, detalhe }) => [nome, detalhe]);

    test("lidas em horas diferentes, cada uma diz a sua", () => {
      expect(emails(comLeituras({ [profills!]: minutosAntes(4), [pessoal!]: minutosAntes(40) }))).toEqual([
        ["E-mail Profills", "há 4 min"],
        ["E-mail Pessoal", "há 40 min"],
      ]);
    });

    test("a conta conectada ainda não lida diz que não foi sincronizada, e a outra segue com a dela", () => {
      expect(emails(comLeituras({ [profills!]: minutosAntes(4) }))).toEqual([
        ["E-mail Profills", "há 4 min"],
        ["E-mail Pessoal", "não sincronizado"],
      ]);
    });
  });
});
