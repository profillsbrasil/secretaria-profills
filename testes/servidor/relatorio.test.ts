import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { caminhosDosDados } from "../../nucleo/ambiente";
import { abrirBanco } from "../../nucleo/banco";
import { STATUS_DO_ATENDIMENTO, somarAoDia, diaEm, type Dia, type EstadoPainel, type Relatorio } from "../../nucleo/dominio";
import { atendimentoFalso, iniciarCrmFalso, type CrmFalso } from "../falsos/crm";
import { subirPalco, type Palco } from "./palco";

setDefaultTimeout(30_000);

let palco: Palco | null = null;
let crm: CrmFalso | null = null;

afterEach(async () => {
  await palco?.limpar();
  await crm?.parar();
  palco = null;
  crm = null;
});

type Envelope<T> = { ok: true; dados: T } | { ok: false; erro: { codigo: string; mensagem: string; acao: string } };

async function subir(): Promise<{ p: Palco; falso: CrmFalso }> {
  let p: Palco | null = null;
  const falso = iniciarCrmFalso({ agora: () => Date.parse(p === null ? new Date().toISOString() : p.bancada.ambiente.agora()) });
  crm = falso;
  p = await subirPalco({ crmRecurso: falso.recurso, crmClientId: falso.clientId });
  palco = p;
  return { p, falso };
}

const fase = (estado: EstadoPainel) => estado.conectores.crm.estado.fase;

async function conectarCrm(p: Palco, falso: CrmFalso): Promise<void> {
  const eventos = await p.eventosDoPainel();
  const destino = (await p.painel("/oauth/crm/iniciar")).headers.get("location");
  if (destino === null) throw new Error("o painel não abriu o login do CRM");
  const query = await falso.autorizar(destino);
  expect((await p.cru(`/oauth/crm/retorno?${query}`, { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(200);
  await eventos.ate((e) => fase(e) === "conectado", "CRM conectado");
}

async function relatorio(p: Palco, consulta = ""): Promise<{ status: number; corpo: Envelope<Relatorio> }> {
  const resposta = await p.agente(`/api/relatorio${consulta}`);
  return { status: resposta.status, corpo: (await resposta.json()) as Envelope<Relatorio> };
}

async function lido(p: Palco, consulta = ""): Promise<Relatorio> {
  const { status, corpo } = await relatorio(p, consulta);
  if (status !== 200 || !corpo.ok) throw new Error(`o relatório falhou: HTTP ${status} ${JSON.stringify(corpo)}`);
  return corpo.dados;
}

const nomesDeFerramenta = (falso: CrmFalso) => falso.registro().chamadasDeFerramenta.map((c) => c.nome);
const chamadasDeAtendimento = (falso: CrmFalso) => falso.registro().chamadasDeFerramenta.filter((c) => c.nome === "meus_atendimentos");

describe("GET /api/relatorio com o CRM conectado", () => {
  test("uma leitura por status, todas com o `desde` do período; o de depois do `ate` fica fora", async () => {
    const { p, falso } = await subir();
    await conectarCrm(p, falso);
    const hoje = diaEm(p.bancada.ambiente.agora());
    const de = somarAoDia(hoje, -10);
    const ate = somarAoDia(hoje, -3);
    falso.dados.atendimentos.push(
      atendimentoFalso(9101, "Concluído", de, { cliente: { id: 8001, nome: "CANARIO Cliente 8001" } }),
      atendimentoFalso(9102, "Pendente", ate, { cliente: { id: 8002, nome: "CANARIO Cliente 8002" } }),
      atendimentoFalso(9103, "Em Andamento", somarAoDia(de, 2), { cliente: { id: 8001, nome: "CANARIO Cliente 8001" } }),
      atendimentoFalso(9104, "Cancelado", somarAoDia(de, 3), { cliente: { id: 8003, nome: "CANARIO Cliente 8003" } }),
      atendimentoFalso(9105, "Pendente", somarAoDia(ate, 1)),
      atendimentoFalso(9100, "Concluído", somarAoDia(de, -1)),
    );
    const dados = await lido(p, `?de=${de}&ate=${ate}`);

    expect(chamadasDeAtendimento(falso).map((c) => c.argumentos)).toEqual(STATUS_DO_ATENDIMENTO.map((status) => ({ status, desde: de, limite: 50 })));
    expect(dados.periodo).toEqual({ de, ate, padrao: false } as never);
    expect(dados.atendimentos).toMatchObject({ motivo: null, erro: null, cortado: false });
    expect(dados.atendimentos.dias.map((d) => [d.dia, d.itens.map((i) => [i.id, i.status])])).toEqual([
      [de, [[9101, "Concluído"]]],
      [somarAoDia(de, 2), [[9103, "Em Andamento"]]],
      [somarAoDia(de, 3), [[9104, "Cancelado"]]],
      [ate, [[9102, "Pendente"]]],
    ]);
    expect(dados.atendimentos.dias[0]?.itens[0]).toEqual({
      id: 9101,
      cliente: { id: 8001, nome: "CANARIO Cliente 8001" },
      cliente_em_quarentena: false,
      assunto: "CANARIO Assunto 9101",
      assunto_em_quarentena: false,
      status: "Concluído",
    });
    expect(dados.contagens).toEqual({
      atendimentos: 4,
      por_status: { "Em Andamento": 1, Concluído: 1, Pendente: 1, Cancelado: 1 },
      clientes_atendidos: 3,
      tarefas_concluidas: 0,
    });
    expect(Date.parse(dados.atendimentos.lido_em ?? "")).toBeGreaterThan(0);
  });
});

describe("GET /api/relatorio: quem pede e o que recebe", () => {
  test("período inválido é 400 entrada_invalida, sem chamar o CRM", async () => {
    const { p, falso } = await subir();
    await conectarCrm(p, falso);
    for (const consulta of ["?de=2026-11-01", "?ate=2026-11-01", "?de=2026-11-10&ate=2026-11-01", "?de=2026-02-30&ate=2026-03-01", "?de=2026-01-01&ate=2026-04-03", "?de=ontem&ate=hoje"]) {
      const { status, corpo } = await relatorio(p, consulta);
      expect([consulta, status, corpo.ok || corpo.erro.codigo]).toEqual([consulta, 400, "entrada_invalida"]);
    }
    expect(nomesDeFerramenta(falso)).toEqual([]);
  });

  test("nada é guardado: sem o texto do CRM na pasta de dados nem no registro, e o cache fica como estava", async () => {
    const { p, falso } = await subir();
    await conectarCrm(p, falso);
    // Uma sincronização antes, para o cache ter linhas que o relatório precisa deixar em paz.
    expect((await p.agente("/api/sincronizar", { method: "POST" })).status).toBe(200);
    const dia: Dia = somarAoDia(diaEm(p.bancada.ambiente.agora()), -1);
    falso.dados.atendimentos.push(
      atendimentoFalso(1, "Concluído", dia, { assunto: "CANARIO-ASSUNTO-LIMPO", cliente: { id: 8777, nome: "CANARIO-NOME-SO-DO-ATENDIMENTO" } }),
    );

    const fotoDoCache = async (): Promise<unknown[]> => {
      let linhas: unknown[] = [];
      await p.reiniciar(() => {
        const banco = abrirBanco(caminhosDosDados(p.bancada.ambiente).banco);
        linhas = banco.sqlite.query("SELECT recurso, chave, json, lido_em FROM crm_cache ORDER BY recurso, chave").all();
        banco.fechar();
      });
      return linhas;
    };
    const antes = await fotoDoCache();
    expect(antes.length).toBeGreaterThan(0);
    // O reinício leva o CRM pelo boot; espera voltar a `conectado` para o relatório ler.
    const eventos = await p.eventosDoPainel();
    await eventos.ate((e) => fase(e) === "conectado", "CRM conectado depois do reinício");

    const dados = await lido(p, `?de=${dia}&ate=${dia}`);
    expect(dados.contagens.atendimentos).toBe(1);
    expect(JSON.stringify(dados)).toContain("CANARIO-ASSUNTO-LIMPO");

    expect(await fotoDoCache()).toEqual(antes);
    for (const onde of [p.bancada.textoDaPastaDeDados(), p.bancada.linhasDoRegistro.join("\n")]) {
      expect(onde).not.toContain("CANARIO-ASSUNTO-LIMPO");
      expect(onde).not.toContain("CANARIO-NOME-SO-DO-ATENDIMENTO");
    }
  });
});
