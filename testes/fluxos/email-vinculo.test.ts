import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { decidirVinculoDoVendedor, lerVinculo, listarVinculos } from "../../nucleo/banco";
import type { Conectores, ResultadoDaFonte, Sincronizacao } from "../../nucleo/conectores";
import { escolherNoVinculo } from "../../nucleo/dominio";
import { contaAssentada, esperar, montarBancada, type Bancada } from "../falsos/bancada";
import { gerarCertificado } from "../falsos/certificado";
import { clienteFalso, iniciarCrmFalso, type CrmFalso } from "../falsos/crm";
import { iniciarImapFalso, type ImapFalso, type MensagemDoFalso, type PastaDoFalso } from "../falsos/imap";

// Cada conta abre conexão de verdade; num runner lento de CI os 5 s padrão não bastam.
setDefaultTimeout(30_000);

const certificado = gerarCertificado();
const PROFILLS = "vendedor@exemplo.test";
const SENHA = "CANARIO-senha-profills-2k9";
const UM_DIA_MS = 86_400_000;
const ASSUNTO_CANARIO = "CANARIO-ASSUNTO-do-cliente";
const NOME_CANARIO = "CANARIO-NOME-do-remetente";

const ENDERECO = {
  comProva: "compras@cliente.exemplo.test",
  semProva: "geral@semprova.exemplo.test",
  doisClientes: "duplo@cliente.exemplo.test",
  semCliente: "desconhecido@nada.exemplo.test",
  automatico: "novidades@cliente.exemplo.test",
};

let bancada: Bancada;
let crm: CrmFalso;
const servidores: ImapFalso[] = [];

afterEach(async () => {
  await bancada.limpar();
  await crm.parar();
  await Promise.all(servidores.splice(0).map((servidor) => servidor.parar()));
});

const minutosAtras = (minutos: number) => new Date(Date.parse(bancada.ambiente.agora()) - minutos * 60_000).toISOString();

function mensagem(uid: number, de: string, extra: Partial<MensagemDoFalso> = {}): MensagemDoFalso {
  return {
    uid,
    dataInterna: minutosAtras(60 + uid),
    de: { nome: NOME_CANARIO, endereco: de },
    para: [PROFILLS],
    assunto: `${ASSUNTO_CANARIO} ${uid}`,
    messageId: `<m${uid}@exemplo.test>`,
    corpo: { texto: `CANARIO-CORPO ${uid}` },
    ...extra,
  };
}

function cadastrar(): void {
  crm.dados.carteira.push(
    clienteFalso(9301, null, { contatos: [{ id: 1, id_cliente: 9301, nome: "CANARIO Contato", telefone: null, email: ENDERECO.comProva, cargo: null }] }),
    clienteFalso(9302, null, { email: ENDERECO.semProva }),
    clienteFalso(9303, null, { contatos: [{ id: 2, id_cliente: 9303, nome: "CANARIO Contato", telefone: null, email: ENDERECO.doisClientes, cargo: null }] }),
    clienteFalso(9304, null, { contatos: [{ id: 3, id_cliente: 9304, nome: "CANARIO Contato", telefone: null, email: ENDERECO.doisClientes, cargo: null }] }),
  );
}

/** Sobe os conectores, o IMAP falso com `mensagens` na entrada e a conta Profills, e liga o CRM quando `comCrm`. */
async function ligado(mensagens: (() => MensagemDoFalso[]) | MensagemDoFalso[], comCrm = true): Promise<{ conectores: Conectores; entrada: PastaDoFalso; contaId: string }> {
  crm = iniciarCrmFalso({ agora: () => Date.parse(bancada?.ambiente.agora() ?? new Date().toISOString()) });
  bancada = montarBancada({ caExtra: certificado.certificado, crmRecurso: crm.recurso, crmClientId: crm.clientId });
  cadastrar();
  const conectores = bancada.ligar();
  await conectores.pronto;
  if (comCrm) {
    const pedido = await conectores.agir("crm", "conectar");
    if (!pedido.ok || pedido.dados.urlAutorizacao === null) throw new Error("o CRM não devolveu a URL de login");
    await conectores.retornoDoCrm(await crm.autorizar(pedido.dados.urlAutorizacao));
  }
  const entrada: PastaDoFalso = { caminho: "INBOX", uidValidity: 1731500000, mensagens: typeof mensagens === "function" ? mensagens() : mensagens };
  const servidor = await iniciarImapFalso({ seguranca: "tls", certificado, contas: { [PROFILLS]: SENHA }, caixas: { [PROFILLS]: [entrada] } });
  servidores.push(servidor);
  const pedido = await conectores.email.adicionar({ rotulo: "Profills", provedor: "outro", endereco: PROFILLS, servidor: "127.0.0.1", porta: servidor.porta, seguranca: "tls", senha: SENHA, janelaDias: 90 });
  if (!pedido.ok) throw new Error(`adicionar falhou: ${pedido.erro.codigo}`);
  const contaId = pedido.dados.id;
  await esperar(conectores, (e) => e.email.contas.some((c) => c.id === contaId && c.estado.fase !== "testando"), "fim do teste da conta");
  await contaAssentada(conectores, contaId);
  return { conectores, entrada, contaId };
}

function fonteEmail(rodada: Sincronizacao): ResultadoDaFonte {
  const fonte = rodada.fontes.find((candidata) => candidata.fonte === "email");
  if (fonte === undefined) throw new Error("a rodada não tem a fonte email");
  return fonte;
}

const buscas = () => crm.registro().chamadasDeFerramenta.filter((c) => c.nome === "buscar_clientes");
const consultados = () => buscas().map((c) => String(c.argumentos.q));

const cenario = () => [
  mensagem(1, ENDERECO.comProva),
  mensagem(2, ENDERECO.comProva),
  mensagem(3, ENDERECO.semProva),
  mensagem(4, ENDERECO.doisClientes),
  mensagem(5, ENDERECO.semCliente),
  mensagem(6, ENDERECO.automatico, { listUnsubscribe: "<mailto:sair@exemplo.test>" }),
];

describe("a fonte email consulta o CRM pelo endereço", () => {

  test("a consulta de endereços que quebra não derruba a rodada: a fonte email leu, sai cortada, e o registro leva só o nome do erro", async () => {
    const { conectores } = await ligado(cenario);
    bancada.banco.sqlite.exec("DROP TABLE contato_vinculo");
    const rodada = await conectores.sincronizar();
    expect(fonteEmail(rodada)).toMatchObject({ situacao: "leu", cortado: true });
    expect(rodada.fontes.map((fonte) => fonte.fonte)).toContain("email");
    const quebrou = bancada.linhasDoRegistro.filter((linha) => linha.includes("sincronizacao.fonte_quebrou"));
    expect(quebrou).toHaveLength(1);
    expect(quebrou[0]).toContain('"fonte":"email"');
    expect(quebrou[0]).not.toContain("contato_vinculo");
  });

  test("a segunda sincronização não consulta endereço com vínculo válido; sem_cliente volta depois de 7 dias", async () => {
    const { conectores } = await ligado(cenario);
    await conectores.sincronizar();
    const primeira = buscas().length;
    await conectores.sincronizar();
    expect(buscas().length).toBe(primeira);

    bancada.avancar(7 * UM_DIA_MS);
    await conectores.sincronizar();
    expect(consultados().slice(primeira)).toEqual([ENDERECO.semCliente]);
  });

  test("a sincronização não pisa confirmado nem nao_cliente, nem depois de 30 dias", async () => {
    const { conectores } = await ligado(cenario);
    await conectores.sincronizar();
    const agora = bancada.ambiente.agora();
    const confirmado = decidirVinculoDoVendedor(bancada.banco, "email", ENDERECO.semProva, (atual) => escolherNoVinculo(atual, { tipo: "cliente", clienteId: 9302 }, agora));
    const naoCliente = decidirVinculoDoVendedor(bancada.banco, "email", ENDERECO.comProva, (atual) => escolherNoVinculo(atual, { tipo: "nao_cliente" }, agora));
    expect([confirmado.ok, naoCliente.ok]).toEqual([true, true]);
    const antes = buscas().length;
    bancada.avancar(31 * UM_DIA_MS);
    await conectores.sincronizar();
    expect(lerVinculo(bancada.banco, "email", ENDERECO.semProva)).toMatchObject({ estado: "confirmado", cliente: { id: 9302 } });
    expect(lerVinculo(bancada.banco, "email", ENDERECO.comProva)).toMatchObject({ estado: "nao_cliente" });
    // Só os outros dois vencidos foram consultados de novo.
    expect(consultados().slice(antes).toSorted()).toEqual([ENDERECO.doisClientes, ENDERECO.semCliente].toSorted());
  });

  test("falha de uma consulta que não é de conexão segue para o próximo endereço", async () => {
    const { conectores } = await ligado([mensagem(1, ENDERECO.comProva), mensagem(2, ENDERECO.semCliente)]);
    crm.botoes.ferramentasMalformadas.add("buscar_clientes");
    const fonte = fonteEmail(await conectores.sincronizar());
    expect(buscas().length).toBe(2);
    expect(fonte).toMatchObject({ situacao: "leu", cortado: true });
    expect("semConsultaAoCrm" in fonte).toBe(false);
    expect(listarVinculos(bancada.banco, "email").size).toBe(0);
  });

  test("o registro leva só o código do erro: nunca o endereço, o nome nem o assunto", async () => {
    const { conectores } = await ligado([mensagem(1, ENDERECO.comProva)]);
    crm.botoes.ferramentasMalformadas.add("buscar_clientes");
    await conectores.sincronizar();
    const registro = bancada.linhasDoRegistro.join("\n");
    expect(registro).toContain("consulta_de_endereco_falhou");
    for (const proibido of [ENDERECO.comProva, NOME_CANARIO, ASSUNTO_CANARIO, "CANARIO-CORPO"]) expect(registro).not.toContain(proibido);
  });
});
