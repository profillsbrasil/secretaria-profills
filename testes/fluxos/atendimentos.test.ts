import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Conectores } from "../../nucleo/conectores";
import { montarBancada, type Bancada } from "../falsos/bancada";
import { atendimentoFalso, iniciarCrmFalso, type CrmFalso } from "../falsos/crm";

setDefaultTimeout(30_000);

let bancada: Bancada;
let crm: CrmFalso;
let solto: (() => void) | null = null;

afterEach(async () => {
  solto?.();
  solto = null;
  await bancada.limpar();
  await crm.parar();
});

function nova(opcoes: { readonly prazoDosAtendimentosMs?: number } = {}): Conectores {
  crm = iniciarCrmFalso({ agora: () => Date.parse(bancada.ambiente.agora()) });
  bancada = montarBancada({ crmRecurso: crm.recurso, crmClientId: crm.clientId, porta: 47_117 });
  return bancada.ligar(opcoes);
}

async function conectado(opcoes: { readonly prazoDosAtendimentosMs?: number } = {}): Promise<Conectores> {
  const conectores = nova(opcoes);
  await conectores.pronto;
  const pedido = await conectores.agir("crm", "conectar");
  if (!pedido.ok || pedido.dados.urlAutorizacao === null) throw new Error("conectar não devolveu a URL");
  const retorno = await conectores.retornoDoCrm(await crm.autorizar(pedido.dados.urlAutorizacao));
  expect(retorno.ok && retorno.dados.fase).toBe("conectado");
  return conectores;
}

const chamadas = () => crm.registro().chamadasDeFerramenta.filter((c) => c.nome === "meus_atendimentos");

describe("atendimentosDesde", () => {

  test("passou de 20 páginas num status: para nele, segue nos outros e marca `cortado`", async () => {
    const conectores = await conectado();
    const desde = crm.dia(-1);
    for (let id = 1; id <= 1001; id += 1) crm.dados.atendimentos.push(atendimentoFalso(id, "Pendente", desde));
    const lido = await conectores.atendimentosDesde(desde);
    expect(lido.tipo === "lido" && lido.cortado).toBe(true);
    expect(lido.tipo === "lido" && lido.itens).toHaveLength(1000);
    expect(chamadas().filter((c) => c.argumentos.status === "Pendente")).toHaveLength(20);
    expect(chamadas()).toHaveLength(23);
  });

  test("passou do prazo: falha como CRM fora do ar, sem esperar o CRM responder", async () => {
    const conectores = await conectado({ prazoDosAtendimentosMs: 200 });
    crm.botoes.segurar = new Promise<void>((resolver) => {
      solto = resolver;
    });
    const lido = await conectores.atendimentosDesde(crm.dia(-1));
    expect(lido).toMatchObject({ tipo: "falhou", erro: { codigo: "crm_fora_do_ar" } });
  });
});
