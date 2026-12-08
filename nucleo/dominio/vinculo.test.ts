import { describe, expect, test } from "bun:test";
import {
  CANDIDATOS_NO_MAXIMO,
  decidirVinculo,
  escolherNoVinculo,
  textoExterno,
  vinculoDe,
  type CandidatoDeVinculo,
  type ClienteDaBusca,
  type Instante,
  type EnderecoEmail,
  type Telefone,
} from "./index";

const cliente = (id: number, nome = `Cliente Canário ${id}`): CandidatoDeVinculo => ({ id, nome: textoExterno(nome), cidade: textoExterno("Curitiba"), uf: textoExterno("PR") });
/** O cliente como a busca devolve, com um contato por telefone. */
const buscado = (id: number, ...telefones: (string | null)[]): ClienteDaBusca => ({ ...cliente(id), contatos: telefones.map((telefone) => ({ telefone, email: null })) });
const com9 = "+5541999998888" as Telefone;
const sem9 = "+554199998888" as Telefone;
const fixo = "+554133334444" as Telefone;
const deFora = "+14155550123" as Telefone;
const AGORA = "2026-11-13T12:00:00.000Z" as Instante;

describe("decidirVinculo", () => {
  const prova = "+5541999998888";
  test.each([
    ["um cliente com o telefone de um contato igual", com9, [buscado(1, prova)], [], { estado: "auto", cliente: cliente(1) }],
    ["o mesmo cliente listado duas vezes conta uma, com os contatos das duas", com9, [buscado(1, "4133334444"), buscado(1, prova)], [], { estado: "auto", cliente: cliente(1) }],
    ["um cliente pelo exato ignora a variante", com9, [buscado(1, prova)], [buscado(2, prova)], { estado: "auto", cliente: cliente(1) }],
    ["dois clientes pelo exato", com9, [buscado(1, prova), buscado(2, prova)], [], { estado: "ambiguo", motivo: "varios_clientes", candidatos: [cliente(1), cliente(2)] }],
    ["dois pelo exato, e a variante não entra", com9, [buscado(1), buscado(2)], [buscado(3)], { estado: "ambiguo", motivo: "varios_clientes", candidatos: [cliente(1), cliente(2)] }],
    ["só a variante, com um cliente", com9, [], [buscado(3)], { estado: "ambiguo", motivo: "variante_do_9", candidatos: [cliente(3)] }],
    ["só a variante, com dois clientes", sem9, [], [buscado(3), buscado(4)], { estado: "ambiguo", motivo: "variante_do_9", candidatos: [cliente(3), cliente(4)] }],
    ["nenhum nas duas", com9, [], [], { estado: "sem_cliente" }],
    ["fixo não tem variante: resposta da variante não vale", fixo, [], [buscado(3)], { estado: "sem_cliente" }],
    ["número de fora sem cliente", deFora, [], [], { estado: "sem_cliente" }],
  ] as const)("%s", (_nome, telefone, exata, variante, esperado) => {
    expect(decidirVinculo({ canal: "whatsapp", telefone }, exata, variante)).toEqual(esperado);
  });

  test.each([
    ["com máscara e 55", "+55 (41) 99999-8888"],
    ["com máscara, sem 55", "(41) 99999-8888"],
    ["só dígitos, sem 55", "41999998888"],
    ["só dígitos, com 55", "5541999998888"],
  ])("telefone do contato %s prova o vínculo", (_nome, guardado) => {
    expect(decidirVinculo({ canal: "whatsapp", telefone: com9 }, [buscado(1, null, guardado)], [])).toEqual({ estado: "auto", cliente: cliente(1) });
  });

  test("número de fora prova só com os mesmos dígitos", () => {
    expect(decidirVinculo({ canal: "whatsapp", telefone: deFora }, [buscado(1, "+1 (415) 555-0123")], [])).toEqual({ estado: "auto", cliente: cliente(1) });
    expect(decidirVinculo({ canal: "whatsapp", telefone: deFora }, [buscado(1, "4155550123")], [])).toMatchObject({ estado: "ambiguo", motivo: "sem_prova_do_telefone" });
  });

  test("um cliente cujo contato tem o número só pela variante do 9 fica para o vendedor, com variante_do_9", () => {
    expect(decidirVinculo({ canal: "whatsapp", telefone: com9 }, [buscado(1, "(41) 9999-8888")], [])).toEqual({ estado: "ambiguo", motivo: "variante_do_9", candidatos: [cliente(1)] });
  });

  test.each([
    ["casou por CNPJ com os mesmos dígitos, contato com outro telefone", [buscado(1, "41 3333-4444")]],
    ["contato sem telefone", [buscado(1, null)]],
    ["resposta sem contatos", [buscado(1)]],
    ["contato com só um pedaço do número", [buscado(1, "99998888")]],
  ] as const)("um cliente sem telefone que prove fica para o vendedor: %s", (_nome, exata) => {
    expect(decidirVinculo({ canal: "whatsapp", telefone: com9 }, exata, [])).toEqual({ estado: "ambiguo", motivo: "sem_prova_do_telefone", candidatos: [cliente(1)] });
  });

  test("o telefone dos contatos não sai na decisão", () => {
    const decisoes = [decidirVinculo({ canal: "whatsapp", telefone: com9 }, [buscado(1, prova)], []), decidirVinculo({ canal: "whatsapp", telefone: com9 }, [buscado(1, "4133334444")], []), decidirVinculo({ canal: "whatsapp", telefone: com9 }, [buscado(1), buscado(2, prova)], [])];
    expect(JSON.stringify(decisoes)).not.toContain("8888");
    expect(JSON.stringify(decisoes)).not.toContain("contatos");
  });

  test("guarda no máximo 10 candidatos", () => {
    const muitos = Array.from({ length: 25 }, (_, i) => buscado(i + 1));
    const decisao = decidirVinculo({ canal: "whatsapp", telefone: com9 }, muitos, []);
    expect(decisao.estado === "ambiguo" && decisao.candidatos.length).toBe(CANDIDATOS_NO_MAXIMO);
  });
});

describe("decidirVinculo no canal e-mail", () => {
  const endereco = "compras@cliente.exemplo.test" as EnderecoEmail;
  const prova = { canal: "email", endereco } as const;
  /** O cliente como a busca devolve, com um contato por e-mail. */
  const comEmails = (id: number, ...emails: (string | null)[]): ClienteDaBusca => ({ ...cliente(id), contatos: emails.map((email) => ({ telefone: null, email })) });

  test.each([
    ["um cliente e o e-mail de um contato igual: auto", [comEmails(1, "outro@cliente.exemplo.test", endereco)], { estado: "auto", cliente: cliente(1) }],
    ["um cliente sem contato com o endereço: sem_prova_do_email", [comEmails(1, "outro@cliente.exemplo.test")], { estado: "ambiguo", motivo: "sem_prova_do_email", candidatos: [cliente(1)] }],
    ["um cliente que o CRM mandou sem contatos: sem_prova_do_email", [comEmails(1)], { estado: "ambiguo", motivo: "sem_prova_do_email", candidatos: [cliente(1)] }],
    ["contato sem e-mail: sem_prova_do_email", [comEmails(1, null)], { estado: "ambiguo", motivo: "sem_prova_do_email", candidatos: [cliente(1)] }],
    ["mais de um cliente: varios_clientes, mesmo com prova", [comEmails(1, endereco), comEmails(2)], { estado: "ambiguo", motivo: "varios_clientes", candidatos: [cliente(1), cliente(2)] }],
    ["nenhum: sem_cliente", [], { estado: "sem_cliente" }],
    ["o mesmo cliente listado duas vezes conta uma, com os contatos das duas", [comEmails(1, "a@cliente.exemplo.test"), comEmails(1, endereco)], { estado: "auto", cliente: cliente(1) }],
  ] as const)("%s", (_nome, busca, esperado) => {
    expect(decidirVinculo(prova, busca)).toEqual(esperado);
  });

  test.each([
    ["maiúscula", "Compras@Cliente.EXEMPLO.test"],
    ["espaço em volta", "  compras@cliente.exemplo.test "],
  ])("e-mail do contato com %s prova o vínculo", (_nome, guardado) => {
    expect(decidirVinculo(prova, [comEmails(1, guardado)])).toEqual({ estado: "auto", cliente: cliente(1) });
  });

  test("a busca da variante não entra: sem cliente pelo endereço, nada de variante_do_9", () => {
    expect(decidirVinculo(prova, [], [comEmails(3, endereco)])).toEqual({ estado: "sem_cliente" });
    expect(decidirVinculo(prova, [comEmails(1)], [comEmails(3)])).toEqual({ estado: "ambiguo", motivo: "sem_prova_do_email", candidatos: [cliente(1)] });
  });

  test("o e-mail dos contatos não sai na decisão", () => {
    expect(JSON.stringify(decidirVinculo(prova, [comEmails(1, endereco)]))).not.toContain("exemplo.test");
  });

  test("vinculoDe leva o endereço em minúsculas como chave e recusa o que não é endereço", () => {
    const vinculo = vinculoDe("email", "Compras@Cliente.Exemplo.test", { estado: "sem_cliente" }, AGORA);
    expect(vinculo).toMatchObject({ canal: "email", chave: endereco, estado: "sem_cliente" });
    expect(() => vinculoDe("email", "+5541999998888", { estado: "sem_cliente" }, AGORA)).toThrow();
  });
});

describe("escolha do vendedor", () => {
  const ambiguo = vinculoDe("whatsapp", com9, { estado: "ambiguo", motivo: "variante_do_9", candidatos: [cliente(1), cliente(2)] }, AGORA);
  const depois = "2026-11-14T12:00:00.000Z" as Instante;

  test("repetir a mesma decisão devolve o mesmo vínculo, sem mudar o instante", () => {
    const primeira = escolherNoVinculo(ambiguo, { tipo: "cliente", clienteId: 2 }, depois);
    if (!primeira.ok) throw new Error("a escolha devia valer");
    expect(escolherNoVinculo(primeira.dados, { tipo: "cliente", clienteId: 2 }, "2026-11-20T12:00:00.000Z" as Instante)).toEqual(primeira);
    const nao = escolherNoVinculo(ambiguo, { tipo: "nao_cliente" }, depois);
    if (!nao.ok) throw new Error("a escolha devia valer");
    expect(escolherNoVinculo(nao.dados, { tipo: "nao_cliente" }, "2026-11-20T12:00:00.000Z" as Instante)).toEqual(nao);
  });
});
