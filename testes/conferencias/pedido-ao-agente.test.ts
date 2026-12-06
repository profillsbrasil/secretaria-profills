import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import {
  EXPLICACAO_DA_FALHA,
  PEDIDO_AO_AGENTE_DA_FALHA,
  PEDIDO_AO_AGENTE_DO_BLOQUEIO,
  bloqueioDe,
  type MotivoDaFalha,
  type MotivoDoBloqueio,
  type Ocupacao,
  type PedidoAoAgente as PedidoDaAtualizacao,
} from "../../nucleo/atualizacao";
import { ERROS, PROBLEMAS, type PedidoAoAgente } from "../../nucleo/dominio";

/**
 * Regra do dono: todo aviso cujo conserto passa pelo agente ou por instalar algo diz o passo literal e
 * traz a mensagem pronta que o vendedor manda ao agente. O compilador cobra que cada linha das tabelas
 * declare `pedidoAoAgente`; esta conferência cobra que a linha que fala de agente, de instalar ou de
 * terminal não declare `null`, e que a mensagem pronta seja texto fixo, sem dado nem código.
 */

const REPO = join(import.meta.dir, "..", "..");

/** O módulo da atualização repete o tipo para não importar o núcleo: o compilador cobra que sejam o mesmo. */
type Igual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const MESMO_TIPO: Igual<PedidoAoAgente, PedidoDaAtualizacao> = true;

/** O texto que, no aviso do vendedor, quer dizer que o conserto passa pelo agente ou por instalar algo. */
const PEDE_O_AGENTE = /agente|instal|terminal/i;

/**
 * Avisos que citam o terminal ou o agente sem que o conserto seja um pedido a ele, cada um com o motivo.
 * Linha nova aqui precisa de motivo que o dono aceitaria.
 */
const ISENTOS: Readonly<Record<string, string>> = {
  navegador_nao_abriu: "o agente não consegue abrir o navegador; o passo é o vendedor digitar o comando no terminal dele, e o agente diz qual",
};

interface Aviso {
  readonly nome: string;
  readonly texto: string;
  readonly pedido: PedidoAoAgente | null | undefined;
}

const OCUPACOES: readonly string[] = ["gravando_no_crm", "sincronizando", "whatsapp_conectando", "crm_conectando", "email_testando"] satisfies readonly Ocupacao[];

function ehImpedimento(motivo: MotivoDoBloqueio): motivo is Exclude<MotivoDoBloqueio, Ocupacao> {
  return !OCUPACOES.includes(motivo);
}

const AVISOS: readonly Aviso[] = [
  ...Object.entries(PROBLEMAS).map(([nome, definicao]) => ({ nome: `PROBLEMAS.${nome}`, texto: definicao.acao, pedido: definicao.pedidoAoAgente })),
  ...Object.entries(ERROS).map(([nome, definicao]) => ({ nome: `ERROS.${nome}`, texto: definicao.acao, pedido: definicao.pedidoAoAgente })),
  ...(Object.keys(PEDIDO_AO_AGENTE_DO_BLOQUEIO) as MotivoDoBloqueio[]).map((motivo) => {
    const bloqueio = bloqueioDoMotivo(motivo);
    return { nome: `bloqueio.${motivo}`, texto: bloqueio.explicacao, pedido: bloqueio.pedidoAoAgente ?? null };
  }),
  ...(Object.keys(EXPLICACAO_DA_FALHA) as MotivoDaFalha[]).map((motivo) => ({ nome: `falha.${motivo}`, texto: EXPLICACAO_DA_FALHA[motivo], pedido: PEDIDO_AO_AGENTE_DA_FALHA[motivo] })),
];

/** O bloqueio que o servidor monta para o motivo: impedimento da máquina ou algo ocupado. */
function bloqueioDoMotivo(motivo: MotivoDoBloqueio) {
  const bloqueio = ehImpedimento(motivo) ? bloqueioDe(motivo, []) : bloqueioDe(null, [motivo]);
  if (bloqueio === null) throw new Error(`sem bloqueio para ${motivo}`);
  return bloqueio;
}

const PEDIDOS = AVISOS.flatMap((aviso) => (aviso.pedido ? [{ nome: aviso.nome, pedido: aviso.pedido }] : []));

/** O que a mensagem pronta nunca leva: crase de comando, caminho, link, e-mail, código cru, número, marcação. */
const PROIBIDO_NA_MENSAGEM: readonly { readonly padrao: RegExp; readonly porque: string }[] = [
  { padrao: /`/, porque: "crase de comando" },
  { padrao: /[/\\]/, porque: "caminho de pasta ou link" },
  { padrao: /https?:|www\./i, porque: "link" },
  { padrao: /@/, porque: "endereço de e-mail" },
  { padrao: /\b[a-z0-9]+_[a-z0-9_]+\b/i, porque: "código de erro cru" },
  { padrao: /\d/, porque: "número, versão ou id" },
  { padrao: /[<>{}$]/, porque: "marcação ou modelo de texto" },
];

function frase(texto: string): boolean {
  return /^[A-ZÀ-Ú]/.test(texto) && /\.$/.test(texto);
}

describe("pedido ao agente", () => {
  test("o tipo do pedido da atualização é o do domínio", () => {
    expect(MESMO_TIPO).toBe(true);
  });

  test.each(AVISOS.filter((aviso) => PEDE_O_AGENTE.test(aviso.texto)).map((aviso) => [aviso.nome, aviso] as const))(
    "%s fala de agente, de instalar ou de terminal e traz a mensagem pronta",
    (nome, aviso) => {
      const chave = nome.split(".").at(-1) ?? nome;
      if (Object.hasOwn(ISENTOS, chave)) return;
      expect(aviso.pedido ?? null).not.toBeNull();
    },
  );

  test("as isenções existem e não têm pedido", () => {
    for (const nome of Object.keys(ISENTOS)) {
      const aviso = AVISOS.find((outro) => outro.nome.endsWith(`.${nome}`));
      expect(aviso).toBeDefined();
      expect(aviso?.pedido ?? null).toBeNull();
    }
  });

  test.each(PEDIDOS.map(({ nome, pedido }) => [nome, pedido] as const))("%s: passo, mensagem e depois são frases fixas, sem dado nem código", (_nome, pedido) => {
    for (const texto of [pedido.passo, pedido.mensagem, ...(pedido.depois === null ? [] : [pedido.depois])]) {
      expect(frase(texto)).toBe(true);
      for (const { padrao, porque } of PROIBIDO_NA_MENSAGEM) expect({ texto, porque, achou: padrao.test(texto) }).toEqual({ texto, porque, achou: false });
    }
    expect(pedido.passo.length).toBeLessThanOrEqual(120);
    expect(pedido.mensagem.length).toBeLessThanOrEqual(280);
    // O agente recebe a mensagem fora do contexto do painel: ela diz de que programa se trata.
    expect(pedido.mensagem).toContain("Secretária Profills");
  });
});

/**
 * Texto solto no painel e nas páginas do servidor que manda pedir algo ao agente. Os que sobram aqui
 * não são aviso de conserto: dizem o que o agente faz no dia a dia.
 */
const PEDIR_AO_AGENTE = /pe[çc]a (?:ao seu agente|a ele|ajuda ao seu agente|ao agente)/i;
const FRASES_QUE_NAO_SAO_CONSERTO: readonly string[] = [
  "Crie uma tarefa ou peça ao seu agente.",
  "Crie uma ou peça ao seu agente.",
  "A agenda é a do CRM. Para marcar ou mudar um compromisso, peça ao seu agente.",
];

function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return nome === "dev" ? [] : arquivos(caminho);
    return /\.tsx?$/.test(nome) && !/\.test\.tsx?$/.test(nome) ? [caminho] : [];
  });
}

describe("texto solto que manda pedir ao agente", () => {
  const fontes = [...arquivos(join(REPO, "nucleo", "painel")), join(REPO, "nucleo", "servidor", "rotas.ts")];
  test.each(fontes.map((caminho) => [relative(REPO, caminho).split(sep).join("/"), caminho] as const))("%s não pede ao agente sem a mensagem pronta", (_nome, caminho) => {
    let fonte = readFileSync(caminho, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const permitida of FRASES_QUE_NAO_SAO_CONSERTO) fonte = fonte.split(permitida).join("");
    const literais = [...fonte.matchAll(/"([^"\n]*)"|`([^`\n]*)`|>([^<>{}\n]+)</g)].map((achado) => achado[1] ?? achado[2] ?? achado[3] ?? "");
    expect(literais.filter((texto) => PEDIR_AO_AGENTE.test(texto))).toEqual([]);
  });
});
