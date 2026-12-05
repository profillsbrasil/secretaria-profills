import type { EstadoPainel, Instante } from "../dominio";
import type { MeuDia, MeuDiaDoPainel } from "../tarefas";
import type { Tom } from "./descrever";
import { fontesDaLateral } from "./lateral";
import { fonteLendo, idadeDaLeituraDoCrm, idadeDoCrm, rodapeDoDia, type EstadoDaSincronizacao } from "./meu-dia";

/**
 * O selo da leitura no alto do Meu dia: há quanto tempo o CRM foi lido, a rodada em curso ou a falha
 * dela, e, aberto, a idade de cada fonte. Tudo sai da leitura de `/api/meu-dia` e do SSE.
 */

export interface SeloDaLeitura {
  readonly tom: Tom;
  readonly texto: string;
  readonly rodando: boolean;
  /** A última rodada não leu o CRM: as listas do CRM são a leitura anterior. */
  readonly crmFalhou: boolean;
}

/** `pedindo` é o pedido desta tela, antes de o primeiro passo da rodada chegar pelo SSE. */
export function seloDaLeitura(dia: MeuDia, rodada: EstadoDaSincronizacao, pedindo: boolean): SeloDaLeitura {
  if (rodada.tipo === "rodando" || pedindo) {
    const fonte = fonteLendo(rodada);
    return { tom: "andamento", texto: fonte === null ? "Sincronizando" : `Sincronizando ${fonte}`, rodando: true, crmFalhou: false };
  }
  if (rodada.crmFalhou) return { tom: "atencao", texto: "CRM sem resposta", rodando: false, crmFalhou: true };
  const idade = idadeDoCrm(dia);
  return { tom: idade.lida ? "ok" : "atencao", texto: `CRM ${idade.texto}`, rodando: false, crmFalhou: false };
}

export interface FonteDaLeitura {
  readonly chave: string;
  readonly nome: string;
  readonly detalhe: string;
}

/**
 * Uma linha por fonte: os três blocos do CRM, cada um com a idade dele, o WhatsApp, cada conta de e-mail
 * pelo rótulo e o que fica nesta máquina. Sem o snapshot do SSE, o e-mail é uma linha só.
 */
export function fontesDaLeitura(dia: MeuDiaDoPainel, estado: EstadoPainel | null, agora: Date): FonteDaLeitura[] {
  const lidaEm = (dia.fontes.find((fonte) => fonte.fonte === "tarefas")?.lidaEm ?? null) as Instante | null;
  const doCrm = (chave: string, nome: string, bloco: MeuDia["propostas_abertas"] | MeuDia["compromissos_de_hoje"] | MeuDia["clientes_sem_atendimento"]): FonteDaLeitura => ({
    chave,
    nome,
    detalhe: `CRM · ${idadeDaLeituraDoCrm(bloco.lido_em, bloco.motivo, lidaEm).texto}`,
  });
  const rodape = rodapeDoDia(dia);
  const whatsapp = rodape.find((linha) => linha.fonte === "whatsapp");
  const emails =
    estado === null
      ? rodape.filter((linha) => linha.fonte === "email").map((linha) => ({ chave: "email", nome: linha.nome, detalhe: linha.idade }))
      : fontesDaLateral(estado, dia, agora)
          .filter((fonte) => fonte.chave.startsWith("email:"))
          .map((fonte) => ({ chave: fonte.chave, nome: fonte.nome, detalhe: fonte.detalhe }));
  return [
    doCrm("agenda", "Agenda de hoje", dia.compromissos_de_hoje),
    doCrm("propostas", "Propostas abertas", dia.propostas_abertas),
    doCrm("carteira", "Sem atendimento", dia.clientes_sem_atendimento),
    ...(whatsapp === undefined ? [] : [{ chave: "whatsapp", nome: "WhatsApp", detalhe: whatsapp.idade }]),
    ...emails,
    { chave: "local", nome: "Tarefas e fila de aprovação", detalhe: "ficam nesta máquina" },
  ];
}
