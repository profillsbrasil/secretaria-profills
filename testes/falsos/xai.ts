/**
 * Serviço de transcrição falso: as duas rotas do xAI que a Secretária usa, num `Bun.serve` em porta livre.
 * `GET /v1/models` confere a chave; `POST /v1/stt` lê o formulário e devolve `{ text, language, duration, words }`,
 * como a documentação em docs.grok.com. Nenhum teste fala com api.x.ai.
 */

/** A única chave que o falso aceita. É de mentira. */
export const CHAVE_DO_XAI_FALSO = "xai-CANARIO-chave-falsa-0000ABCD";

export interface PedidoAoStt {
  readonly autorizacao: string | null;
  /** Os nomes dos campos do formulário, na ordem em que chegaram. */
  readonly campos: readonly string[];
  readonly modelo: string | null;
  readonly idioma: string | null;
  readonly formato: string | null;
  readonly termos: readonly string[];
  readonly bytesDoArquivo: number;
}

export interface BotoesDoXaiFalso {
  /** O texto que a transcrição devolve. */
  texto: string;
  /** Status HTTP fixo para o `/v1/stt`, no lugar da transcrição. `null` transcreve. */
  statusDoStt: number | null;
  /** Status HTTP fixo para o `/v1/models`. `null` confere a chave. */
  statusDosModelos: number | null;
  /** `Retry-After` das respostas de erro. */
  esperaS: number | null;
  /** Enquanto não for `null`, o `/v1/stt` espera esta promessa antes de responder. */
  segurar: Promise<void> | null;
}

export interface XaiFalso {
  readonly raiz: URL;
  readonly botoes: BotoesDoXaiFalso;
  readonly pedidosAoStt: PedidoAoStt[];
  /** Quantas conferências de chave chegaram. */
  conferencias(): number;
  parar(): Promise<void>;
}

export function subirXaiFalso(): XaiFalso {
  const botoes: BotoesDoXaiFalso = { texto: "Oi, aqui é o cliente. Pode mandar a proposta da Profills?", statusDoStt: null, statusDosModelos: null, esperaS: null, segurar: null };
  const pedidosAoStt: PedidoAoStt[] = [];
  let conferencias = 0;
  const erro = (status: number) =>
    Response.json({ error: `status ${status}` }, { status, headers: botoes.esperaS === null ? {} : { "Retry-After": String(botoes.esperaS) } });
  const autorizada = (req: Request) => req.headers.get("authorization") === `Bearer ${CHAVE_DO_XAI_FALSO}`;

  const servidor = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === "GET" && url.pathname === "/v1/models") {
        conferencias += 1;
        if (botoes.statusDosModelos !== null) return erro(botoes.statusDosModelos);
        return autorizada(req) ? Response.json({ object: "list", data: [{ id: "grok-voice-transcribe-2.0", object: "model" }] }) : erro(401);
      }
      if (req.method === "POST" && url.pathname === "/v1/stt") {
        const formulario = await req.formData();
        const arquivo = formulario.get("file");
        const texto = (nome: string) => {
          const valor = formulario.get(nome);
          return typeof valor === "string" ? valor : null;
        };
        pedidosAoStt.push({
          autorizacao: req.headers.get("authorization"),
          campos: [...formulario.keys()],
          modelo: texto("model"),
          idioma: texto("language"),
          formato: texto("format"),
          termos: formulario.getAll("keyterm").filter((termo): termo is string => typeof termo === "string"),
          bytesDoArquivo: arquivo instanceof Blob ? arquivo.size : -1,
        });
        if (botoes.segurar !== null) await botoes.segurar;
        if (!autorizada(req)) return erro(401);
        if (botoes.statusDoStt !== null) return erro(botoes.statusDoStt);
        if (!(arquivo instanceof Blob)) return erro(400);
        return Response.json({ text: botoes.texto, language: "pt", duration: 4.2, words: [] });
      }
      return erro(404);
    },
  });

  return {
    raiz: new URL(`http://127.0.0.1:${servidor.port}`),
    botoes,
    pedidosAoStt,
    conferencias: () => conferencias,
    parar: () => servidor.stop(true),
  };
}
