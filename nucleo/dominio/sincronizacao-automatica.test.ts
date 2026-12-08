import { describe, expect, test } from "bun:test";
import {
  LEITURA_VELHA_MS,
  decidirSincronizacaoAutomatica,
  diaEm,
  type ContaEmailComEstado,
  type EnderecoEmail,
  type EstadoCrm,
  type EstadoEmail,
  type EstadoWhatsapp,
  type IdContaEmail,
  type Instante,
  type LidoEmDasFontes,
  type RetratoDosConectores,
  type Telefone,
} from "./index";

const AGORA = "2026-11-14T12:00:00.000Z" as Instante;
const antesDeAgora = (ms: number) => new Date(Date.parse(AGORA) - ms).toISOString() as Instante;
const MINUTO = 60_000;

const CRM_CONECTADO: EstadoCrm = { fase: "conectado", conexaoExpiraEm: "2027-02-12T12:00:00.000Z" as Instante, verificadoEm: AGORA, ferramentas: 12 };
const CONTA = { telefone: "+5511912345678" as Telefone };
const WA_CONECTADO: EstadoWhatsapp = { fase: "conectado", conta: CONTA, verificadoEm: AGORA, espelho: "ao_vivo", ultimaAtividade: null };
const EMAIL_CONECTADO: EstadoEmail = { fase: "conectado", verificadoEm: AGORA, caixaDeEntrada: null };
const ID_A = "00000000-0000-4000-8000-00000000000a" as IdContaEmail;
const ID_B = "00000000-0000-4000-8000-00000000000b" as IdContaEmail;

function conta(id: IdContaEmail, estado: EstadoEmail): ContaEmailComEstado {
  return { id, rotulo: id.slice(-1), provedor: "outro", config: { endereco: `${id.slice(-1)}@exemplo.com` as EnderecoEmail, servidor: "imap.exemplo.com", porta: 993, seguranca: "tls" }, janelaDias: 30, estado, proximaTentativaEm: null };
}

function retrato(parcial: { crm?: EstadoCrm; whatsapp?: EstadoWhatsapp; contas?: readonly ContaEmailComEstado[] } = {}): RetratoDosConectores {
  return { crm: parcial.crm ?? { fase: "desconectado" }, whatsapp: parcial.whatsapp ?? { fase: "desconectado" }, email: { pulado: false, contas: parcial.contas ?? [] } };
}

const NADA_LIDO: LidoEmDasFontes = { agenda: null, propostas: null, carteira: null, conversas: null, email: new Map() };
const lidoTudo = (instante: Instante, email: ReadonlyMap<IdContaEmail, Instante> = new Map()): LidoEmDasFontes => ({
  agenda: { lidoEm: instante, dia: diaEm(instante) },
  propostas: instante,
  carteira: instante,
  conversas: instante,
  email,
});

function aoAbrir(conectores: RetratoDosConectores, lidoEm: LidoEmDasFontes, extra: { ultimaRodadaEm?: Instante; esperarAte?: Instante } = {}) {
  return decidirSincronizacaoAutomatica({ gatilho: { tipo: "painel_aberto", conectores, lidoEm }, agora: AGORA, ultimaRodadaEm: extra.ultimaRodadaEm ?? null, esperarAte: extra.esperarAte ?? null });
}

describe("decidirSincronizacaoAutomatica: o painel abre", () => {
  test("sem conector conectado, não dispara", () => {
    expect(aoAbrir(retrato(), NADA_LIDO)).toEqual({ dispara: false, motivo: "nada_conectado" });
  });

  test("dispara com a leitura mais velha acima de 30 minutos, e não com 30 minutos ou menos", () => {
    const conectores = retrato({ crm: CRM_CONECTADO, whatsapp: WA_CONECTADO });
    const velha = { ...lidoTudo(antesDeAgora(5 * MINUTO)), conversas: antesDeAgora(LEITURA_VELHA_MS + 1) };
    expect(aoAbrir(conectores, velha)).toEqual({ dispara: true, motivo: "leitura_velha", fonte: "conversas" });
    expect(aoAbrir(conectores, { ...velha, conversas: antesDeAgora(LEITURA_VELHA_MS) })).toEqual({ dispara: false, motivo: "leitura_recente" });
  });

  test("o e-mail vale pela conta conectada lida há mais tempo, e a conta conectada nunca lida dispara", () => {
    const conectores = retrato({ contas: [conta(ID_A, EMAIL_CONECTADO), conta(ID_B, EMAIL_CONECTADO)] });
    const recente = antesDeAgora(5 * MINUTO);
    expect(aoAbrir(conectores, { ...NADA_LIDO, email: new Map([[ID_A, recente]]) })).toEqual({ dispara: true, motivo: "sem_leitura", fonte: "email" });
    expect(aoAbrir(conectores, { ...NADA_LIDO, email: new Map([[ID_A, recente], [ID_B, antesDeAgora(LEITURA_VELHA_MS + MINUTO)]]) })).toEqual({ dispara: true, motivo: "leitura_velha", fonte: "email" });
    expect(aoAbrir(conectores, { ...NADA_LIDO, email: new Map([[ID_A, recente], [ID_B, recente]]) })).toEqual({ dispara: false, motivo: "leitura_recente" });
  });

  describe("a virada do dia", () => {
    // Brasília é UTC-3: 02:50Z é 23h50 de 13/11, e 03:05Z é 0h05 de 14/11.
    const ONTEM_23H50 = "2026-11-14T02:50:00.000Z" as Instante;
    const HOJE_0H05 = "2026-11-14T03:05:00.000Z" as Instante;
    const lidaOntem = lidoTudo(ONTEM_23H50);

    function aoAbrirEm(agora: Instante, conectores: RetratoDosConectores, lidoEm: LidoEmDasFontes, ultimaRodadaEm: Instante | null) {
      return decidirSincronizacaoAutomatica({ gatilho: { tipo: "painel_aberto", conectores, lidoEm }, agora, ultimaRodadaEm, esperarAte: null });
    }

    test("a agenda de ontem, com a última rodada também de ontem, dispara mesmo dentro dos 30 minutos", () => {
      expect(aoAbrirEm(HOJE_0H05, retrato({ crm: CRM_CONECTADO }), lidaOntem, ONTEM_23H50)).toEqual({ dispara: true, motivo: "virou_o_dia", fonte: "agenda" });
    });

    test("depois do reinício, sem a memória da última rodada, a agenda de ontem dispara", () => {
      expect(aoAbrirEm(HOJE_0H05, retrato({ crm: CRM_CONECTADO }), lidaOntem, null)).toEqual({ dispara: true, motivo: "virou_o_dia", fonte: "agenda" });
    });
  });
});
