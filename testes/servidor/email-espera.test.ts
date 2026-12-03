import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { EstadoAgente, VisaoDaContaEmail } from "../../nucleo/dominio";
import { gerarCertificado } from "../falsos/certificado";
import { iniciarImapFalso, type ImapFalso } from "../falsos/imap";
import { subirPalco, type Palco } from "./palco";

setDefaultTimeout(30_000);

const ENDERECO = "vendedor@empresa.test";
const SENHA = "CANARIO-senha-espera-http-5t";
const certificado = gerarCertificado();

let palco: Palco | null = null;
let imap: ImapFalso | null = null;

afterEach(async () => {
  await palco?.limpar();
  await imap?.parar();
  palco = null;
  imap = null;
});

interface Resposta {
  readonly status: number;
  readonly ok: boolean;
  readonly dados: unknown;
  readonly erro?: { readonly codigo: string; readonly acao: string; readonly proximaTentativaEm?: string };
}

async function json(resposta: Response): Promise<Resposta> {
  return { status: resposta.status, ...((await resposta.json()) as Omit<Resposta, "status">) };
}

const postar = (corpo?: unknown): RequestInit =>
  corpo === undefined ? { method: "POST" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) };

describe("e-mail em espera, pela API", () => {
  test("o agente recebe a hora da próxima tentativa no erro, no estado e no diagnóstico, e o reinício a mantém", async () => {
    imap = await iniciarImapFalso({ seguranca: "tls", certificado, contas: { [ENDERECO]: SENHA } });
    const p = (palco = await subirPalco({ caExtra: certificado.certificado }));
    await p.servidor.pronto;
    const doPainel = await p.eventosDoPainel();
    const adicionada = await json(await p.painel("/api/email/contas", postar({ rotulo: "Profills", provedor: "outro", endereco: ENDERECO, servidor: "127.0.0.1", porta: imap.porta, seguranca: "tls", senha: SENHA })));
    const id = (adicionada.dados as VisaoDaContaEmail).id;
    await doPainel.ate((e) => e.email.contas[0]?.estado.fase === "conectado", "conectada");

    imap.trocarModo("fecha_na_saudacao");
    expect(await json(await p.painel(`/api/email/contas/${id}/testar`, postar()))).toMatchObject({ ok: true, dados: { estado: { fase: "conectado" } } });
    const comEspera = await doPainel.ate((e) => e.email.contas[0]?.proximaTentativaEm != null, "próxima tentativa no SSE");
    const proxima = comEspera.email.contas[0]!.proximaTentativaEm!;
    expect(Date.parse(proxima) - Date.parse(p.bancada.ambiente.agora())).toBeGreaterThan(110_000);
    const conexoes = imap.conexoes().length;

    const recusa = await json(await p.agente(`/api/email/contas/${id}/testar`, postar()));
    expect(recusa).toMatchObject({ status: 429, erro: { codigo: "email_servidor_em_espera", proximaTentativaEm: proxima } });
    expect(recusa.erro?.acao).toContain("openssl");
    expect(await json(await p.painel(`/api/email/contas/${id}/testar`, postar()))).toMatchObject({ status: 429, erro: { codigo: "email_servidor_em_espera" } });
    const estado = (await json(await p.agente("/api/estado"))).dados as EstadoAgente;
    expect(estado.email.contas[0]).toMatchObject({ id, proximaTentativaEm: proxima });
    expect(await json(await p.agente("/api/diagnostico"))).toMatchObject({ dados: { email: { contas: [{ id, proximaTentativaEm: proxima }] } } });

    await p.reiniciar();
    await p.servidor.pronto;
    expect(((await json(await p.agente("/api/estado"))).dados as EstadoAgente).email.contas[0]).toMatchObject({ proximaTentativaEm: proxima });
    expect(await json(await p.agente(`/api/email/contas/${id}/testar`, postar()))).toMatchObject({ status: 429, erro: { codigo: "email_servidor_em_espera" } });
    expect(imap.conexoes().length).toBe(conexoes);
  });
});
