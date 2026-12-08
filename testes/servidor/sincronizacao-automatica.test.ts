import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { LEITURA_VELHA_MS, type DecisaoAutomatica } from "../../nucleo/dominio";
import { gerarCertificado } from "../falsos/certificado";
import { iniciarCrmFalso, type CrmFalso } from "../falsos/crm";
import { type ImapFalso } from "../falsos/imap";
import { subirPalco, type Palco } from "./palco";

setDefaultTimeout(30_000);

let palco: Palco | null = null;
let crm: CrmFalso | null = null;
let imap: ImapFalso | null = null;

afterEach(async () => {
  await palco?.limpar();
  await crm?.parar();
  await imap?.parar();
  palco = null;
  crm = null;
  imap = null;
});

/** Janela de observação: uma rodada que fosse disparar teria este tempo para chamar o CRM. */
const JANELA_MS = 300;
const MINUTO = 60_000;
const certificado = gerarCertificado();
/** O SSE traz o fim de uma rodada de sincronização. */
const FIM_DA_RODADA = '"etapa":"terminou"';

type Envelope<T> = { ok: true; dados: T } | { ok: false; erro: { codigo: string } };

async function dados<T>(resposta: Promise<Response>): Promise<T> {
  const envelope = (await (await resposta).json()) as Envelope<T>;
  if (!envelope.ok) throw new Error(`a API recusou: ${JSON.stringify(envelope.erro)}`);
  return envelope.dados;
}

async function subir(): Promise<{ p: Palco; crm: CrmFalso }> {
  let p: Palco | null = null;
  const falso = iniciarCrmFalso({ agora: () => Date.parse(p === null ? new Date().toISOString() : p.bancada.ambiente.agora()) });
  crm = falso;
  p = await subirPalco({ crmRecurso: falso.recurso, crmClientId: falso.clientId, caExtra: certificado.certificado }, { sincronizacaoAutomatica: true });
  palco = p;
  // O relógio do palco parte da hora de verdade, e os testes o adiantam até uma hora: perto da meia-noite de Brasília, o dia viraria no meio do teste e a agenda seria relida por `virou_o_dia`.
  const ateAVirada = ateUmMinutoAntesDaMeiaNoite(p) + MINUTO;
  if (ateAVirada < 3 * 60 * MINUTO) p.bancada.avancar(ateAVirada + MINUTO);
  return { p, crm: falso };
}

/** As ferramentas que o CRM falso recebeu depois da chamada número `desde`. */
const ferramentas = (falso: CrmFalso, desde = 0) =>
  falso
    .registro()
    .chamadasDeFerramenta.slice(desde)
    .map((chamada) => chamada.nome);

/**
 * O vendedor faz o login do CRM pelo painel. Chegar a `conectado` dispara uma rodada: o helper espera ela terminar
 * e devolve quantas ferramentas o CRM falso recebeu até ali, para o teste contar só as que vêm depois.
 */
async function conectarCrm(p: Palco, falso: CrmFalso): Promise<number> {
  const eventos = await p.eventosDoPainel();
  const destino = (await p.painel("/oauth/crm/iniciar")).headers.get("location");
  if (destino === null) throw new Error("o painel não abriu o login do CRM");
  const retorno = await p.cru(`/oauth/crm/retorno?${await falso.autorizar(destino)}`, { headers: { "Sec-Fetch-Site": "cross-site" } });
  if (retorno.status !== 200) throw new Error(`o retorno do CRM respondeu HTTP ${retorno.status}`);
  await eventos.ate((e) => e.conectores.crm.estado.fase === "conectado", "CRM conectado");
  await eventos.ateTexto(FIM_DA_RODADA, "o fim da rodada de quando o CRM conectou");
  eventos.fechar();
  return falso.registro().chamadasDeFerramenta.length;
}

/** Quanto falta para 23h59 de Brasília (UTC-3, sem horário de verão), pelo relógio do palco, com pelo menos um minuto de folga. */
function ateUmMinutoAntesDaMeiaNoite(p: Palco): number {
  const agora = Date.parse(p.bancada.ambiente.agora());
  const meiaNoite = new Date(agora);
  meiaNoite.setUTCHours(3, 0, 0, 0);
  let alvo = meiaNoite.getTime() - MINUTO;
  while (alvo <= agora + MINUTO) alvo += 24 * 60 * MINUTO;
  return alvo - agora;
}

const abrirOPainel = (p: Palco) => dados<DecisaoAutomatica>(p.painel("/api/painel/aberto", { method: "POST" }));

describe("a Secretária sincroniza sozinha só nos dois momentos do vendedor", () => {

  test("abrir o painel com a leitura de mais de 30 minutos sincroniza; com 30 minutos ou menos, não", async () => {
    const { p, crm: falso } = await subir();
    const desde = await conectarCrm(p, falso);
    const eventos = await p.eventosDoPainel();

    p.bancada.avancar(10 * MINUTO);
    expect(await abrirOPainel(p)).toEqual({ dispara: false, motivo: "rodou_ha_pouco" });
    await Bun.sleep(JANELA_MS);
    expect(ferramentas(falso, desde)).toEqual([]);

    p.bancada.avancar(LEITURA_VELHA_MS - 10 * MINUTO + MINUTO);
    expect(await abrirOPainel(p)).toEqual({ dispara: true, motivo: "leitura_velha", fonte: "agenda" });
    await eventos.ateTexto(FIM_DA_RODADA, "o fim da rodada de quando o painel abriu");
    expect(ferramentas(falso, desde)).toContain("minha_agenda");
  });
});
