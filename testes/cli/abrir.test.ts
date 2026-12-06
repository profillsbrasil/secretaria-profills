import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caminhosDosDados } from "../../nucleo/ambiente";
import { lerArquivoDoServidor } from "../../nucleo/servidor";
import { entrarComoPainel, prepararPasta, rodar } from "./rodar";

setDefaultTimeout(60_000);

let pasta: ReturnType<typeof prepararPasta> | null = null;
afterEach(async () => {
  if (pasta === null) return;
  await rodar(pasta.bancada.dirDados, ["parar", "--json"]);
  await pasta.bancada.limpar();
  pasta = null;
});

/** Pasta com um "navegador" que anota cada URL que recebe, uma por linha: cada linha é uma aba nova. */
function pastaComNavegadorFalso() {
  const preparada = prepararPasta();
  const urls = join(preparada.bancada.dirFalso, "urls");
  const navegador = join(preparada.bancada.dirFalso, "navegador.ts");
  writeFileSync(navegador, `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(urls)}, (process.argv[2] ?? "") + "\\n");`);
  const ambiente = caminhosDosDados(preparada.ambiente()).ambiente;
  writeFileSync(ambiente, JSON.stringify({ ...JSON.parse(readFileSync(ambiente, "utf8")), navegador: [process.execPath, navegador] }));
  return {
    preparada,
    dir: preparada.bancada.dirDados,
    abas: () => (existsSync(urls) ? readFileSync(urls, "utf8").split("\n").filter(Boolean).length : 0),
    servidor: () => lerArquivoDoServidor(caminhosDosDados(preparada.ambiente()).servidor),
  };
}

/** Uma aba do painel viva: entra como o navegador e segura o canal de eventos, lendo o que chega nele. */
async function abaViva(dir: string) {
  const { origem, cookie } = await entrarComoPainel(dir);
  const corta = new AbortController();
  const canal = await fetch(`${origem}/api/eventos`, { headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin" }, signal: corta.signal });
  if (canal.status !== 200 || canal.body === null) throw new Error(`o canal de eventos respondeu ${canal.status}`);
  const leitor = canal.body.getReader();
  let lido = "";
  void (async () => {
    for (;;) {
      const parte = await leitor.read().catch(() => ({ done: true as const, value: undefined }));
      if (parte.done) return;
      lido += new TextDecoder().decode(parte.value);
    }
  })();
  return {
    origem,
    cookie,
    chamadas: () => lido.split("event: chamar\n").length - 1,
    fechar: () => corta.abort(),
  };
}

describe("abrir com o painel já aberto", () => {
  test("com uma aba viva, não abre outra: chama a aba, no mesmo servidor e porta, e a sessão dela segue valendo", async () => {
    const p = pastaComNavegadorFalso();
    pasta = p.preparada;
    const primeiro = await rodar(p.dir, ["abrir", "--json"]);
    expect(primeiro.envelope?.dados).toEqual({ navegador: true, subiu: true, jaAberto: false });
    expect(p.abas()).toBe(1);
    const servidorAntes = p.servidor();

    const aba = await abaViva(p.dir);
    const segundo = await rodar(p.dir, ["abrir", "--json"]);
    expect(segundo.envelope?.dados).toEqual({ navegador: true, subiu: false, jaAberto: true });
    const emTexto = await rodar(p.dir, ["abrir"]);
    expect(emTexto.stdout).toContain("O painel já estava aberto no navegador do vendedor");
    expect(emTexto.stdout).toContain("`bun secretaria abrir --nova-aba`");
    const paralelos = await Promise.all([rodar(p.dir, ["abrir", "--json"]), rodar(p.dir, ["abrir", "--json"])]);
    for (const saida of paralelos) expect(saida.envelope?.dados).toEqual({ navegador: true, subiu: false, jaAberto: true });

    expect(p.abas()).toBe(1);
    expect(p.servidor()).toEqual(servidorAntes);
    expect(aba.chamadas()).toBe(4);
    expect((await fetch(`${aba.origem}/api/estado`, { headers: { Cookie: aba.cookie, "Sec-Fetch-Site": "same-origin" } })).status).toBe(200);
    for (const saida of [segundo, emTexto, ...paralelos]) expect(saida.stdout + saida.stderr).not.toContain("/entrar");
    aba.fechar();
  });

  test("--nova-aba abre outra aba mesmo com uma viva, sem chamar a que está aberta", async () => {
    const p = pastaComNavegadorFalso();
    pasta = p.preparada;
    const aba = await abaViva(p.dir);
    const nova = await rodar(p.dir, ["abrir", "--nova-aba", "--json"]);
    expect(nova.envelope?.dados).toEqual({ navegador: true, subiu: false, jaAberto: false });
    expect(p.abas()).toBe(1);
    expect(aba.chamadas()).toBe(0);
    aba.fechar();
  });

  test("fechada a aba, o abrir seguinte volta a abrir uma", async () => {
    const p = pastaComNavegadorFalso();
    pasta = p.preparada;
    const aba = await abaViva(p.dir);
    expect((await rodar(p.dir, ["abrir", "--json"])).envelope?.dados).toMatchObject({ jaAberto: true });
    aba.fechar();
    const depois = await rodar(p.dir, ["abrir", "--json"]);
    expect(depois.envelope?.dados).toEqual({ navegador: true, subiu: false, jaAberto: false });
    expect(p.abas()).toBe(1);
  });

  test("--sem-navegador e --nova-aba juntos é comando errado", async () => {
    const saida = await rodar(join(import.meta.dir, "sem-pasta"), ["abrir", "--sem-navegador", "--nova-aba", "--json"]);
    expect(saida.codigo).toBe(2);
    expect(saida.envelope?.erro?.mensagem).toContain("não os dois");
  });
});
