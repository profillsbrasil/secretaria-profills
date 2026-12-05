import { z } from "zod";
import { conversasIgnoradasValendo, listarCartoes, listarRevisoes, listarVinculos, marcarTrecho, type BancoAberto } from "../banco";
import { LIMITE_DAS_LEITURAS, type Conectores } from "../conectores";
import {
  DESFECHOS_SEM_CARTAO,
  diaEm,
  falha,
  lerIdDeMensagem,
  lerJid,
  ok,
  telefoneDoJid,
  tipoDaConversa,
  type ClienteDoVinculo,
  type Instante,
  type Resultado,
  type Telefone,
  type Trecho,
  MENSAGENS_DO_TRECHO_NO_MAXIMO,
} from "../dominio";
import {
  AVISO_DA_REVISAO,
  atendimentosDoCliente,
  cartoesDaConversa,
  classificarConversa,
  clienteParaRevisar,
  comoLer,
  decidirMarcacao,
  emSegundos,
  lerDesde,
  leituraDosAtendimentos,
  marcasDasConversas,
  periodoDaRevisao,
  revisaoVista,
  trechoPendente,
  type ClasseDaConversa,
  type ConversaPendente,
  type ConversaSemCliente,
  type PedidoDeTrecho,
  type RevisaoPendente,
  type TrechoPendente,
} from "../revisao";
import type { Publicador } from "./eventos";
import { lerCorpo } from "./guarda";
import { respostaJson, type Rota } from "./rotas";

/** O que a revisão lê dos conectores. Nada aqui grava no WhatsApp nem no CRM. */
export type ConectoresDaRevisao = Pick<Conectores, "estado" | "listarConversas" | "mensagensEntre" | "resolverIdentidades" | "lerMensagem" | "atendimentosDesde" | "leituraDeConversas">;

/** Quantas conversas um pedido de pendentes lê, uma leitura do wacli cada. O que passa disso sai `cortado` e volta no próximo pedido. */
export const CONVERSAS_LIDAS_NO_MAXIMO = 100;
const LOTE_DE_IDENTIDADES = 50;

/** O trecho que quem pede aponta, com os instantes lidos no WhatsApp e o cliente da conversa. */
export interface TrechoLido {
  readonly trecho: Trecho;
  readonly cliente: ClienteDoVinculo;
}

/** Lê o trecho de um pedido: confere a conversa e o cliente e acha cada mensagem no WhatsApp. Marcar e propor com origem usam o mesmo. */
export type LerTrecho = (pedido: PedidoDeTrecho) => Promise<Resultado<TrechoLido>>;

/** O WhatsApp em `conectado` ou `atencao` tem a store da conta confirmada; nas outras fases não há o que ler, ou a conta ainda não é a do trabalho. */
function portaoDoWhatsapp(conectores: Pick<Conectores, "estado">): Resultado<never> | null {
  const fase = conectores.estado().whatsapp.fase;
  return fase === "conectado" || fase === "atencao" ? null : falha("whatsapp_desconectado");
}

/** O telefone de cada conversa: o do JID, o da leitura guardada, ou o par que `contacts resolve` confirma para um `@lid`. */
async function telefonesDasConversas(conectores: ConectoresDaRevisao, jids: readonly string[]): Promise<{ readonly porJid: ReadonlyMap<string, Telefone>; readonly incompleto: boolean }> {
  const guardados = new Map((conectores.leituraDeConversas()?.itens ?? []).map((lida) => [lida.conversa, lida.telefone]));
  const porJid = new Map<string, Telefone>();
  const lids: string[] = [];
  for (const jid of jids) {
    const telefone = telefoneDoJid(jid) ?? guardados.get(jid) ?? null;
    if (telefone !== null) porJid.set(jid, telefone);
    else if (jid.endsWith("@lid")) lids.push(jid);
  }
  let incompleto = false;
  for (let inicio = 0; inicio < lids.length; inicio += LOTE_DE_IDENTIDADES) {
    const pares = await conectores.resolverIdentidades(lids.slice(inicio, inicio + LOTE_DE_IDENTIDADES));
    if (!pares.ok) {
      incompleto = true;
      continue;
    }
    for (const par of pares.dados) if (par.resolvido && par.telefone !== null) porJid.set(par.entrada, par.telefone);
  }
  return { porJid, incompleto };
}

export function criarLeitorDeTrechos(banco: BancoAberto, conectores: ConectoresDaRevisao): LerTrecho {
  return async (pedido) => {
    const portao = portaoDoWhatsapp(conectores);
    if (portao !== null) return portao;
    if (tipoDaConversa(pedido.conversa, "") !== "direta") return falha("entrada_invalida", "Só conversa direta do WhatsApp tem revisão; grupo fica de fora.");
    const telefone = (await telefonesDasConversas(conectores, [pedido.conversa])).porJid.get(pedido.conversa) ?? null;
    const cliente = clienteParaRevisar(telefone, telefone === null ? undefined : listarVinculos(banco, "whatsapp").get(telefone));
    if (!cliente.ok) return cliente;
    const primeira = await conectores.lerMensagem(pedido.conversa, pedido.primeira);
    if (!primeira.ok) return primeira;
    const ultima = pedido.ultima === pedido.primeira ? primeira : await conectores.lerMensagem(pedido.conversa, pedido.ultima);
    if (!ultima.ok) return ultima;
    if (Date.parse(primeira.dados.em) > Date.parse(ultima.dados.em)) return falha("entrada_invalida", "A primeira mensagem do trecho vem depois da última. Confira a ordem dos ids.");
    return ok({
      trecho: { canal: pedido.canal, conversa: pedido.conversa, primeira: { id: primeira.dados.id, em: primeira.dados.em }, ultima: { id: ultima.dados.id, em: ultima.dados.em } },
      cliente: cliente.dados,
    });
  };
}

export interface DependenciasDaRevisao {
  readonly banco: BancoAberto;
  readonly conectores: ConectoresDaRevisao;
  readonly publicador: Pick<Publicador, "tarefasMudaram">;
  readonly lerTrecho: LerTrecho;
  agora(): Instante;
}

const consultaDosPendentes = z.object({
  de: z.string().optional(),
  ate: z.string().optional(),
  incluir_revisadas: z.enum(["1"]).optional(),
});

const corpoDeMarcar = z.strictObject({
  canal: z.literal("whatsapp"),
  conversa: z.string().refine((valor) => lerJid(valor) !== null),
  primeira: z.string().refine((valor) => lerIdDeMensagem(valor) !== null),
  ultima: z.string().refine((valor) => lerIdDeMensagem(valor) !== null),
  desfecho: z.enum(DESFECHOS_SEM_CARTAO),
});

const FORMA_DOS_PENDENTES = "Mande ?de=AAAA-MM-DD&ate=AAAA-MM-DD, as duas ou nenhuma, e ?incluir_revisadas=1 para ver também o que já foi revisado.";
const FORMA_DE_MARCAR = `Mande {"canal":"whatsapp","conversa":"<JID>","primeira":"<id da mensagem>","ultima":"<id da mensagem>","desfecho":"${DESFECHOS_SEM_CARTAO.join('"|"')}"}.`;

interface Lida {
  readonly conversa: string;
  readonly telefone: Telefone | null;
  readonly classe: Exclude<ClasseDaConversa, { readonly tipo: "fora" }>;
  readonly desde: Instante;
  readonly trecho: TrechoPendente;
}

export function montarRotasDeRevisao(deps: DependenciasDaRevisao): readonly Rota[] {
  const { banco, conectores } = deps;

  /**
   * As conversas com mensagem depois da marca. A lista do WhatsApp (`chats list`, as 200 mais recentes) diz quem teve
   * mensagem depois da marca; cada uma dessas é lida entre a marca e o fim do período (`messages list`), sem texto
   * para fora. O CRM é lido uma vez, e só quando há conversa com cliente para mostrar.
   */
  async function pendentes(consulta: z.infer<typeof consultaDosPendentes>): Promise<Resultado<RevisaoPendente>> {
    const agora = deps.agora();
    const periodo = periodoDaRevisao(consulta, agora);
    if (!periodo.ok) return periodo;
    const { inicio, fim } = periodo.dados;
    const incluirRevisadas = consulta.incluir_revisadas === "1";
    const portao = portaoDoWhatsapp(conectores);
    if (portao !== null) return portao;
    const listadas = await conectores.listarConversas({ limite: LIMITE_DAS_LEITURAS });
    if (!listadas.ok) return listadas;

    const marcas = marcasDasConversas(listarRevisoes(banco, "whatsapp"));
    const fora = { nao_cliente: 0, sem_cliente: 0, ignoradas: 0, ja_revisadas: 0 };
    const candidatas = listadas.dados.flatMap((conversa) => {
      if (conversa.tipo !== "direta" || conversa.ultimaMensagemEm === null) return [];
      const marca = marcas.get(conversa.jid) ?? null;
      const desde = lerDesde(periodo.dados, marca, incluirRevisadas);
      const ultima = Date.parse(conversa.ultimaMensagemEm);
      if (ultima > Date.parse(desde)) return [{ conversa: conversa.jid, desde }];
      // Já revisada: a última mensagem cai no período e não passa da marca. Com `incluir_revisadas`, `desde` é o início do período e nada cai aqui.
      if (marca !== null && ultima > Date.parse(inicio) && (fim === null || ultima < Date.parse(fim))) fora.ja_revisadas += 1;
      return [];
    });
    // A lista vem das mais recentes. Cheia e sem nenhuma de antes do período, pode ter ficado conversa de fora.
    const listaCheia = listadas.dados.length >= LIMITE_DAS_LEITURAS && !listadas.dados.some((conversa) => conversa.ultimaMensagemEm !== null && Date.parse(conversa.ultimaMensagemEm) <= Date.parse(inicio));
    const telefones = await telefonesDasConversas(conectores, candidatas.map((candidata) => candidata.conversa));
    let cortado = listaCheia || telefones.incompleto;

    const vinculos = listarVinculos(banco, "whatsapp");
    const ignoradas = new Set(conversasIgnoradasValendo(banco, "whatsapp", diaEm(agora)).map((marca) => marca.id));
    const paraLer: Omit<Lida, "trecho">[] = [];
    for (const { conversa, desde } of candidatas) {
      const telefone = telefones.porJid.get(conversa) ?? null;
      const classe = classificarConversa(telefone, telefone === null ? undefined : vinculos.get(telefone), telefone !== null && ignoradas.has(telefone));
      if (classe.tipo === "fora") fora[classe.por === "ignorada" ? "ignoradas" : classe.por] += 1;
      else paraLer.push({ conversa, telefone, classe, desde });
    }
    if (paraLer.length > CONVERSAS_LIDAS_NO_MAXIMO) cortado = true;

    const lidas: Lida[] = [];
    for (const candidata of paraLer.slice(0, CONVERSAS_LIDAS_NO_MAXIMO)) {
      const mensagens = await conectores.mensagensEntre(candidata.conversa, {
        depois: emSegundos(candidata.desde),
        antes: fim === null ? null : emSegundos(fim),
        limite: MENSAGENS_DO_TRECHO_NO_MAXIMO,
      });
      if (!mensagens.ok) {
        cortado = true;
        continue;
      }
      const trecho = trechoPendente(mensagens.dados.mensagens, mensagens.dados.ilegiveis);
      if (trecho !== null) lidas.push({ ...candidata, trecho });
    }
    lidas.sort((a, b) => Date.parse(a.trecho.primeira.em) - Date.parse(b.trecho.primeira.em) || a.conversa.localeCompare(b.conversa));

    const comCliente = lidas.filter((lida) => lida.classe.tipo === "revisar");
    const leitura = comCliente.length === 0 ? null : await conectores.atendimentosDesde(periodo.dados.de);
    const cartoes = listarCartoes(banco);
    const conversas: ConversaPendente[] = lidas.flatMap((lida) => {
      const { classe, telefone } = lida;
      if (classe.tipo !== "revisar" || telefone === null) return [];
      return [
        {
          conversa: lida.conversa,
          telefone,
          vinculo: classe.vinculo,
          cliente: classe.cliente,
          marca: marcas.get(lida.conversa) ?? null,
          trecho: lida.trecho,
          ler: comoLer(lida.conversa, lida.desde, lida.trecho),
          cartoes: cartoesDaConversa(cartoes, lida.conversa, periodo.dados),
          atendimentos: leitura === null ? null : atendimentosDoCliente(leitura, classe.cliente.id, periodo.dados),
        },
      ];
    });
    const escolher: ConversaSemCliente[] = lidas.flatMap((lida) =>
      lida.classe.tipo === "escolher"
        ? [{ conversa: lida.conversa, telefone: lida.telefone, motivo: lida.classe.motivo, motivo_da_duvida: lida.classe.motivo_da_duvida, candidatos: lida.classe.candidatos.length, trecho: lida.trecho }]
        : [],
    );
    return ok({
      aviso: AVISO_DA_REVISAO,
      periodo: { de: periodo.dados.de, ate: periodo.dados.ate, padrao: periodo.dados.padrao, incluir_revisadas: incluirRevisadas },
      conversas,
      escolher_cliente: escolher,
      fora,
      cortado,
      atendimentos: leituraDosAtendimentos(leitura, agora),
    });
  }

  async function marcar(corpo: unknown) {
    const lido = corpoDeMarcar.safeParse(corpo);
    if (!lido.success) return falha("entrada_invalida", FORMA_DE_MARCAR);
    const { desfecho, ...pedido } = lido.data;
    const trecho = await deps.lerTrecho(pedido);
    if (!trecho.ok) return trecho;
    const marcado = marcarTrecho(banco, trecho.dados.trecho, (revisoes) => decidirMarcacao({ trecho: trecho.dados.trecho, desfecho, revisoes, agora: deps.agora() }));
    if (!marcado.ok) return marcado;
    if (marcado.dados.nova) deps.publicador.tarefasMudaram();
    return ok({ canal: pedido.canal, conversa: pedido.conversa, ...revisaoVista(marcado.dados.revisao), nova: marcado.dados.nova });
  }

  return [
    {
      metodo: "GET",
      caminho: "/api/revisao/pendentes",
      quem: ["agente"],
      async tratar({ req, server, url, chamador }) {
        // Lê uma conversa por vez no wacli e o CRM por até 60 s; o `Bun.serve` fecharia a conexão parada por 10 s.
        server.timeout(req, 0);
        // Parâmetro repetido vale o primeiro, como no relatório.
        const primeiro = (nome: string) => url.searchParams.get(nome) ?? undefined;
        const consulta = consultaDosPendentes.safeParse({ de: primeiro("de"), ate: primeiro("ate"), incluir_revisadas: primeiro("incluir_revisadas") });
        if (!consulta.success) return respostaJson(falha("entrada_invalida", FORMA_DOS_PENDENTES), chamador);
        return respostaJson(await pendentes(consulta.data), chamador);
      },
    },
    {
      metodo: "POST",
      caminho: "/api/revisao/marcar",
      quem: ["agente"],
      async tratar({ req, chamador }) {
        const corpo = await lerCorpo(req);
        if (!corpo.ok) return respostaJson(falha(corpo.codigo), chamador);
        return respostaJson(await marcar(corpo.valor), chamador);
      },
    },
  ];
}
