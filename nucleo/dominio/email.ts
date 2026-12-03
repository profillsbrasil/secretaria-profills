import type { Segredo } from "../cofre";
import {
  PRAZOS_MS,
  parado,
  pedidoForaDeHora,
  somar,
  venceu,
  type EfeitoArmarPrazo,
  type EfeitoGravar,
  type Pedido,
  type Transicao,
} from "./maquina";
import { chaveDoServidor, type FalhaEmEspera } from "./email-espera";
import type {
  ConfigEmail,
  EnderecoEmail,
  EntradaConectar,
  EstadoDuravel,
  EstadoEmail,
  Instante,
  ProblemaDe,
  ProvedorEmail,
  TextoExterno,
} from "./tipos";

export type FalhaDoImap = "senha_recusada" | "senha_de_app_exigida" | "servidor_inacessivel" | "certificado_invalido";

/** Login, `STATUS INBOX` e logout. É o que a casca do IMAP devolve. `em_espera` não abriu conexão. */
export type ResultadoDoTesteImap =
  | { readonly ok: true; readonly mensagens: number; readonly naoLidas: number }
  | { readonly ok: false; readonly motivo: FalhaDoImap; readonly detalhe: TextoExterno }
  | FalhaEmEspera;

/**
 * O que a casca achou da conta. `resultado` `null` é só o cofre, sem login: o boot e a
 * reconciliação depois de um efeito que falhou. O login fica no `testar` e na coleta.
 */
export type SondagemEmail =
  | { readonly senha: "ausente" }
  | { readonly senha: "presente"; readonly resultado: ResultadoDoTesteImap | null };

export type EventoEmail =
  | { readonly tipo: "pedido_conectar"; readonly entrada: EntradaConectar["email"] }
  | Pedido
  /** Só o WhatsApp repareia; a casca monta `pedido_<ação>` para toda ação. */
  | { readonly tipo: "pedido_reparear" }
  /**
   * A senha volta no evento para a máquina mandá-la ao cofre sem guardá-la no estado. `config` é a
   * que passou: a do pedido ou, se o servidor dele não respondeu, outro servidor da predefinição.
   */
  | { readonly tipo: "teste_ok"; readonly mensagens: number; readonly naoLidas: number; readonly senha: Segredo; readonly config: ConfigEmail }
  | { readonly tipo: "teste_falhou"; readonly motivo: FalhaDoImap; readonly detalhe: TextoExterno }
  | { readonly tipo: "sondagem"; readonly resultado: SondagemEmail }
  /** A conta já conectada leu por outro servidor da predefinição, porque o dela não respondeu. */
  | { readonly tipo: "servidor_trocado"; readonly config: ConfigEmail }
  | { readonly tipo: "prazo_vencido" };

/** Gravar a conta. `config` vem só quando um login passou com ela: é a configuração nova da conta. */
export interface EfeitoGravarConta extends EfeitoGravar<"email"> {
  readonly config?: ConfigEmail;
}

export type EfeitoEmail =
  | { readonly tipo: "testar"; readonly config: ConfigEmail; readonly senha: Segredo }
  /** Lê a senha do cofre e testa com a config gravada da conta. */
  | { readonly tipo: "sondar" }
  | { readonly tipo: "guardar_senha"; readonly senha: Segredo }
  | { readonly tipo: "apagar_senha" }
  | EfeitoArmarPrazo
  | EfeitoGravarConta;

type Resultado = Transicao<EstadoEmail, EfeitoEmail>;

/** Um servidor IMAP: a parte da `ConfigEmail` que não é o endereço da conta. */
export type ServidorImap = Pick<ConfigEmail, "servidor" | "porta" | "seguranca">;

export interface Predefinicao extends ServidorImap {
  /**
   * Outros nomes do mesmo serviço, com a mesma porta e segurança, na ordem em que a Secretária os
   * tenta quando o servidor da conta não responde.
   */
  readonly alternativos: readonly string[];
  /** O provedor recusa a senha da conta e só aceita senha de app. */
  readonly senhaDeApp: boolean;
  /** `false` quando o valor veio de fonte de terceiros e não passou por uma conta real. O campo segue editável. */
  readonly conferida: boolean;
  /** Link que o painel mostra para o vendedor criar a senha certa. */
  readonly ajuda: string | null;
}

/**
 * Tabela única de predefinições. `outro` não tem: o vendedor informa servidor, porta e segurança.
 * O IMAP da Profills é `mail.kinghost.net`, conferido com conta real em 03/12/2026. O nome que estava
 * aqui antes, `imap.kinghost.net`, veio de um manual de terceiros e parou de responder; ele fica de
 * alternativo, para quando o padrão não responder.
 */
export const PREDEFINICOES_DE_EMAIL: { readonly [P in ProvedorEmail]: Predefinicao | null } = {
  profills: { servidor: "mail.kinghost.net", porta: 993, seguranca: "tls", alternativos: ["imap.kinghost.net"], senhaDeApp: false, conferida: true, ajuda: null },
  gmail: {
    servidor: "imap.gmail.com",
    porta: 993,
    seguranca: "tls",
    alternativos: [],
    senhaDeApp: true,
    conferida: true,
    ajuda: "https://myaccount.google.com/apppasswords",
  },
  outro: null,
};

/** O que o vendedor digitou vence; o que faltou sai da predefinição. Sem predefinição e com falta, `null`. */
export function configDoProvedor(
  provedor: ProvedorEmail,
  endereco: EnderecoEmail,
  campos: { readonly servidor?: string; readonly porta?: number; readonly seguranca?: ConfigEmail["seguranca"] },
): ConfigEmail | null {
  const base = PREDEFINICOES_DE_EMAIL[provedor];
  const servidor = campos.servidor ?? base?.servidor;
  const porta = campos.porta ?? base?.porta;
  const seguranca = campos.seguranca ?? base?.seguranca;
  return servidor === undefined || porta === undefined || seguranca === undefined ? null : { endereco, servidor, porta, seguranca };
}

/** Os servidores da predefinição do provedor, o padrão primeiro. Sem predefinição, nenhum. */
export function servidoresDoProvedor(provedor: ProvedorEmail): readonly ServidorImap[] {
  const base = PREDEFINICOES_DE_EMAIL[provedor];
  if (base === null) return [];
  return [base.servidor, ...base.alternativos].map((servidor) => ({ servidor, porta: base.porta, seguranca: base.seguranca }));
}

/**
 * Onde uma operação tenta a conexão, um servidor por vez e cada um no máximo uma vez: o da `config`
 * primeiro e, quando ele é um dos `servidores` do provedor, os outros na ordem deles. Servidor que o
 * vendedor digitou à mão fica sozinho: a Secretária não troca o que ele escolheu.
 */
export function servidoresParaTentar(servidores: readonly ServidorImap[], config: ConfigEmail): readonly [ConfigEmail, ...ConfigEmail[]] {
  const daConfig = (servidor: ServidorImap) => chaveDoServidor(servidor) === chaveDoServidor(config) && servidor.seguranca === config.seguranca;
  if (!servidores.some(daConfig)) return [config];
  return [config, ...servidores.filter((servidor) => !daConfig(servidor)).map(({ servidor, porta, seguranca }) => ({ endereco: config.endereco, servidor, porta, seguranca }))];
}

const PROBLEMA_DA_FALHA: { readonly [F in FalhaDoImap]: ProblemaDe<"email"> } = {
  senha_recusada: "email_senha_recusada",
  senha_de_app_exigida: "email_senha_recusada",
  servidor_inacessivel: "email_servidor_inacessivel",
  certificado_invalido: "email_certificado_invalido",
};

/** No provedor que só aceita senha de app, toda recusa de senha vira o problema próprio dele. */
export function problemaDaFalha(provedor: ProvedorEmail, motivo: FalhaDoImap): ProblemaDe<"email"> {
  const recusa = motivo === "senha_recusada" || motivo === "senha_de_app_exigida";
  if (recusa && PREDEFINICOES_DE_EMAIL[provedor]?.senhaDeApp === true) return "email_gmail_senha_de_app";
  return PROBLEMA_DA_FALHA[motivo];
}

const DESCONECTADO: EstadoDuravel<"email"> = { fase: "desconectado" };

function aplicarSondagem(estado: EstadoEmail, resultado: SondagemEmail, agora: Instante, provedor: ProvedorEmail): Resultado {
  if (estado.fase === "testando") return parado(estado);
  if (estado.fase === "desconectado") {
    // Senha sem conta conectada: sobra de uma queda entre gravar o cofre e gravar a linha.
    return resultado.senha === "ausente" ? parado(estado) : { estado, efeitos: [{ tipo: "apagar_senha" }] };
  }
  if (resultado.senha === "ausente") {
    return { estado: DESCONECTADO, efeitos: [{ tipo: "gravar", estado: DESCONECTADO }, { tipo: "apagar_senha" }] };
  }
  const teste = resultado.resultado;
  // Sem login, ou sem conexão por causa da espera do servidor: nada novo sobre a senha.
  if (teste === null || (!teste.ok && teste.motivo === "em_espera")) return parado(estado);
  if (teste.ok) {
    const novo: EstadoDuravel<"email"> = {
      fase: "conectado",
      verificadoEm: agora,
      caixaDeEntrada: { mensagens: teste.mensagens, naoLidas: teste.naoLidas },
    };
    return { estado: novo, efeitos: [{ tipo: "gravar", estado: novo }] };
  }
  const codigo = problemaDaFalha(provedor, teste.motivo);
  if (codigo === "email_servidor_inacessivel") return parado(estado);
  if (estado.fase === "atencao" && estado.problema.codigo === codigo) return parado(estado);
  const novo: EstadoDuravel<"email"> = { fase: "atencao", problema: { codigo, desde: agora, detalhe: teste.detalhe } };
  return { estado: novo, efeitos: [{ tipo: "gravar", estado: novo }] };
}

/**
 * Máquina pura de uma conta de e-mail. Credencial que não passou no teste nunca vai ao cofre.
 * `provedor` é da conta e não muda: decide o problema de uma senha recusada.
 */
export function transicionarEmail(estado: EstadoEmail, evento: EventoEmail, agora: Instante, provedor: ProvedorEmail): Resultado {
  if (pedidoForaDeHora(estado, evento)) return parado(estado);
  switch (evento.tipo) {
    case "pedido_conectar": {
      if (estado.fase !== "desconectado" && estado.fase !== "atencao") return parado(estado);
      const { config, senha } = evento.entrada;
      const expiraEm = somar(agora, PRAZOS_MS.testeDoEmail);
      return {
        estado: { fase: "testando", config, expiraEm, anterior: estado },
        efeitos: [{ tipo: "testar", config, senha }, { tipo: "armar_prazo", ate: expiraEm }],
      };
    }
    case "pedido_cancelar":
      return estado.fase === "testando" ? parado(estado.anterior) : parado(estado);
    case "pedido_desconectar":
      return { estado: DESCONECTADO, efeitos: [{ tipo: "gravar", estado: DESCONECTADO }, { tipo: "apagar_senha" }] };
    case "pedido_testar":
      return { estado, efeitos: [{ tipo: "sondar" }] };
    case "pedido_confirmar":
    case "pedido_recusar":
    case "pedido_reparear":
      return parado(estado);
    case "teste_ok": {
      if (estado.fase !== "testando") return parado(estado);
      const novo: EstadoDuravel<"email"> = {
        fase: "conectado",
        verificadoEm: agora,
        caixaDeEntrada: { mensagens: evento.mensagens, naoLidas: evento.naoLidas },
      };
      // O cofre vem antes da linha: uma queda no meio deixa senha sem linha, que a sondagem apaga.
      return {
        estado: novo,
        efeitos: [{ tipo: "guardar_senha", senha: evento.senha }, { tipo: "gravar", estado: novo, config: evento.config }],
      };
    }
    case "servidor_trocado":
      // Só conta com senha no cofre faz login: a fase fica, e a configuração nova vai para a linha.
      return estado.fase === "conectado" || estado.fase === "atencao"
        ? { estado, efeitos: [{ tipo: "gravar", estado, config: evento.config }] }
        : parado(estado);
    case "teste_falhou":
      return estado.fase === "testando"
        ? parado({ fase: "atencao", problema: { codigo: problemaDaFalha(provedor, evento.motivo), desde: agora, detalhe: evento.detalhe } })
        : parado(estado);
    case "prazo_vencido":
      return estado.fase === "testando" && venceu(agora, estado.expiraEm) ? parado(estado.anterior) : parado(estado);
    case "sondagem":
      return aplicarSondagem(estado, evento.resultado, agora, provedor);
  }
}

/** Entre dois `testar` da mesma conta pedidos pelo agente. Um laço de testes faria o provedor bloquear a conta. */
export const INTERVALO_DO_TESTE_DO_AGENTE_MS = 30_000;
