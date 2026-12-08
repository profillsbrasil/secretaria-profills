import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  textoExterno,
  vinculoDe,
  type Dia,
  type Instante,
  type MarcaDeConversaIgnorada,
  type Telefone,
} from "../dominio";
import {
  apagarCache,
  conversasIgnoradasValendo,
  desfazerDecisaoDoVendedor,
  gravarConversasLidas,
  gravarVinculoConsultado,
  ignorarConversa,
  lerConversasLidas,
  lerVinculo,
  prepararBanco,
  type BancoAberto,
} from "./index";

const pastas: string[] = [];
const abertos: BancoAberto[] = [];

function banco(): BancoAberto {
  const pasta = mkdtempSync(join(tmpdir(), "secretaria-vinculos-"));
  pastas.push(pasta);
  const aberto = prepararBanco({
    caminho: join(pasta, "secretaria.db"),
    caminhoDoVendedor: join(pasta, "meu.db"),
    dirBackups: join(pasta, "backups"),
    pastaDoVendedor: join(pasta, "meu"),
    agora: "2026-11-13T12:00:00.000Z" as Instante,
  });
  abertos.push(aberto);
  return aberto;
}

afterEach(() => {
  for (const aberto of abertos.splice(0)) aberto.fechar();
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

const AGORA = "2026-11-13T12:00:00.000Z" as Instante;
const TEL = "+5541999998888" as Telefone;
const cliente = (id: number) => ({ id, nome: textoExterno(`Cliente Canário ${id}`), cidade: textoExterno("Curitiba"), uf: textoExterno("PR") });
const auto = (id = 1, em = AGORA) => vinculoDe("whatsapp", TEL, { estado: "auto", cliente: cliente(id) }, em);

describe("contato_vinculo", () => {

  const LOGO_DEPOIS = "2026-11-13T12:05:00.000Z" as Instante;

  test("desfazer não apaga o que não é decisão do vendedor", () => {
    const b = banco();
    gravarVinculoConsultado(b, auto());
    expect(desfazerDecisaoDoVendedor(b, "whatsapp", TEL, LOGO_DEPOIS)).toEqual({ desfeito: false, mudou: false });
    expect(lerVinculo(b, "whatsapp", TEL)).toEqual(auto());
    gravarVinculoConsultado(b, vinculoDe("whatsapp", TEL, { estado: "sem_cliente" }, AGORA));
    expect(desfazerDecisaoDoVendedor(b, "whatsapp", TEL, LOGO_DEPOIS).mudou).toBe(false);
    expect(lerVinculo(b, "whatsapp", TEL)?.estado).toBe("sem_cliente");
  });
});

describe("conversa_ignorada", () => {
  const marca = (extra: Partial<MarcaDeConversaIgnorada> = {}): MarcaDeConversaIgnorada => ({
    tipo: "conversa",
    id: TEL,
    nome: textoExterno("Cliente Canário"),
    quem: "vendedor",
    motivo: null,
    ate: "2026-11-20" as Dia,
    ...extra,
  });

  test("vale até o dia `ate`: nesse dia a marca sai do banco", () => {
    const b = banco();
    ignorarConversa(b, "whatsapp", marca(), AGORA);
    expect(conversasIgnoradasValendo(b, "whatsapp", "2026-11-19" as Dia)).toEqual([marca()]);
    expect(conversasIgnoradasValendo(b, "whatsapp", "2026-11-20" as Dia)).toEqual([]);
    expect(b.sqlite.query("SELECT count(*) AS n FROM conversa_ignorada").get()).toEqual({ n: 0 });
  });
});

describe("cache das conversas", () => {
  test("uma linha `atual`, trocada inteira, e apagar o cache apaga também esta", () => {
    const b = banco();
    expect(lerConversasLidas(b)).toBeNull();
    gravarConversasLidas(b, { itens: [1] }, AGORA);
    gravarConversasLidas(b, { itens: [2] }, "2026-11-14T12:00:00.000Z" as Instante);
    expect(lerConversasLidas(b)).toEqual({ json: { itens: [2] }, lidoEm: "2026-11-14T12:00:00.000Z" as Instante });
    apagarCache(b);
    expect(lerConversasLidas(b)).toBeNull();
  });
});
