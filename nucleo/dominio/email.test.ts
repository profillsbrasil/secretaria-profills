import { describe, expect, test } from "bun:test";
import { Segredo } from "../cofre";
import {
  PREDEFINICOES_DE_EMAIL,
  configDoProvedor,
  problemaDaFalha,
  servidoresDoProvedor,
  servidoresParaTentar,
  textoExterno,
  transicionarEmail,
  type ConfigEmail,
  type EfeitoEmail,
  type EnderecoEmail,
  type EstadoEmail,
  type EventoEmail,
  type Instante,
} from "./index";

const AGORA = "2026-11-11T12:00:00.000Z" as Instante;
const EM_30_S = "2026-11-11T12:00:30.000Z" as Instante;
const DEPOIS_DE_1_MIN = "2026-11-11T12:01:00.000Z" as Instante;
/** O prazo do teste do `conectar`: um minuto depois de `AGORA`, para caber o teste de dois servidores. */
const FIM_DO_TESTE = DEPOIS_DE_1_MIN;
const ANTES = "2026-11-10T09:00:00.000Z" as Instante;
const SENHA = Segredo.de("CANARIO-SENHA-EMAIL");
const CONFIG: ConfigEmail = {
  endereco: "vendedor@exemplo.com.br" as EnderecoEmail,
  servidor: "imap.exemplo.com.br",
  porta: 993,
  seguranca: "tls",
};
/** O servidor por onde o login passou, outro que o do pedido. */
const OUTRO_SERVIDOR: ConfigEmail = { ...CONFIG, servidor: "imap2.exemplo.com.br" };
const DETALHE = textoExterno("AUTHENTICATIONFAILED");

const desconectado: EstadoEmail = { fase: "desconectado" };
const testando: EstadoEmail = { fase: "testando", config: CONFIG, expiraEm: FIM_DO_TESTE, anterior: desconectado };
const conectado: EstadoEmail = {
  fase: "conectado",
  verificadoEm: ANTES,
  caixaDeEntrada: { mensagens: 7, naoLidas: 2 },
};
const conectadoAgora: EstadoEmail = { ...conectado, verificadoEm: AGORA, caixaDeEntrada: { mensagens: 9, naoLidas: 1 } };
const senhaRecusada: EstadoEmail = {
  fase: "atencao",
  problema: { codigo: "email_senha_recusada", desde: AGORA, detalhe: DETALHE },
};

const sondagem = (resultado: Extract<EventoEmail, { tipo: "sondagem" }>["resultado"]): EventoEmail => ({
  tipo: "sondagem",
  resultado,
});

interface Linha {
  readonly nome: string;
  readonly de: EstadoEmail;
  readonly evento: EventoEmail;
  readonly agora?: Instante;
  readonly para: EstadoEmail;
  readonly efeitos: readonly EfeitoEmail[];
}

const TABELA: readonly Linha[] = [
  {
    nome: "conectar testa a credencial antes de guardar",
    de: desconectado,
    evento: { tipo: "pedido_conectar", entrada: { config: CONFIG, senha: SENHA } },
    para: testando,
    efeitos: [{ tipo: "testar", config: CONFIG, senha: SENHA }, { tipo: "armar_prazo", ate: FIM_DO_TESTE }],
  },
  {
    nome: "teste aprovado guarda a senha antes de gravar a linha, com o servidor por onde o login passou",
    de: testando,
    evento: { tipo: "teste_ok", mensagens: 9, naoLidas: 1, senha: SENHA, config: OUTRO_SERVIDOR },
    para: conectadoAgora,
    efeitos: [{ tipo: "guardar_senha", senha: SENHA }, { tipo: "gravar", estado: conectadoAgora, config: OUTRO_SERVIDOR }],
  },
  {
    nome: "servidor trocado na conta conectada grava a configuração sem mudar a fase",
    de: conectado,
    evento: { tipo: "servidor_trocado", config: OUTRO_SERVIDOR },
    para: conectado,
    efeitos: [{ tipo: "gravar", estado: conectado, config: OUTRO_SERVIDOR }],
  },
  {
    nome: "servidor trocado na conta em atenção também grava",
    de: senhaRecusada,
    evento: { tipo: "servidor_trocado", config: OUTRO_SERVIDOR },
    para: senhaRecusada,
    efeitos: [{ tipo: "gravar", estado: senhaRecusada, config: OUTRO_SERVIDOR }],
  },
  {
    nome: "teste reprovado vira atenção sem gravar nada",
    de: testando,
    evento: { tipo: "teste_falhou", motivo: "senha_recusada", detalhe: DETALHE },
    para: senhaRecusada,
    efeitos: [],
  },
  {
    nome: "certificado inválido no teste vira atenção",
    de: testando,
    evento: { tipo: "teste_falhou", motivo: "certificado_invalido", detalhe: DETALHE },
    para: { fase: "atencao", problema: { codigo: "email_certificado_invalido", desde: AGORA, detalhe: DETALHE } },
    efeitos: [],
  },
  {
    nome: "cancelar volta à fase anterior",
    de: { ...testando, anterior: senhaRecusada },
    evento: { tipo: "pedido_cancelar" },
    para: senhaRecusada,
    efeitos: [],
  },
  {
    nome: "prazo vencido volta à fase anterior",
    de: testando,
    evento: { tipo: "prazo_vencido" },
    agora: DEPOIS_DE_1_MIN,
    para: desconectado,
    efeitos: [],
  },
  {
    nome: "sondagem aprovada renova a verificação",
    de: conectado,
    evento: sondagem({ senha: "presente", resultado: { ok: true, mensagens: 9, naoLidas: 1 } }),
    para: conectadoAgora,
    efeitos: [{ tipo: "gravar", estado: conectadoAgora }],
  },
  {
    nome: "senha recusada na sondagem vira atenção gravada",
    de: conectado,
    evento: sondagem({ senha: "presente", resultado: { ok: false, motivo: "senha_recusada", detalhe: DETALHE } }),
    para: senhaRecusada,
    efeitos: [{ tipo: "gravar", estado: senhaRecusada }],
  },
  {
    nome: "servidor fora do ar na sondagem não muda nada",
    de: conectado,
    evento: sondagem({ senha: "presente", resultado: { ok: false, motivo: "servidor_inacessivel", detalhe: DETALHE } }),
    para: conectado,
    efeitos: [],
  },
  {
    nome: "servidor em espera na sondagem não muda nada",
    de: conectado,
    evento: sondagem({ senha: "presente", resultado: { ok: false, motivo: "em_espera", ate: EM_30_S } }),
    para: conectado,
    efeitos: [],
  },
  {
    nome: "sondagem só do cofre, com a senha lá, mantém a conta conectada",
    de: conectado,
    evento: sondagem({ senha: "presente", resultado: null }),
    para: conectado,
    efeitos: [],
  },
  {
    nome: "sondagem só do cofre, com a senha lá, mantém a atenção",
    de: senhaRecusada,
    evento: sondagem({ senha: "presente", resultado: null }),
    para: senhaRecusada,
    efeitos: [],
  },
  {
    nome: "senha órfã sem linha é apagada também sem login",
    de: desconectado,
    evento: sondagem({ senha: "presente", resultado: null }),
    para: desconectado,
    efeitos: [{ tipo: "apagar_senha" }],
  },
  {
    nome: "linha conectada sem senha no cofre desconecta",
    de: conectado,
    evento: sondagem({ senha: "ausente" }),
    para: desconectado,
    efeitos: [{ tipo: "gravar", estado: desconectado }, { tipo: "apagar_senha" }],
  },
  {
    nome: "senha órfã sem linha é apagada",
    de: desconectado,
    evento: sondagem({ senha: "presente", resultado: { ok: true, mensagens: 1, naoLidas: 0 } }),
    para: desconectado,
    efeitos: [{ tipo: "apagar_senha" }],
  },
  {
    nome: "desconectar grava a linha antes de apagar a senha",
    de: conectado,
    evento: { tipo: "pedido_desconectar" },
    para: desconectado,
    efeitos: [{ tipo: "gravar", estado: desconectado }, { tipo: "apagar_senha" }],
  },
];

describe("transicionarEmail", () => {
  test.each(TABELA.map((linha) => [linha.nome, linha] as const))("%s", (_nome, linha) => {
    expect(transicionarEmail(linha.de, linha.evento, linha.agora ?? AGORA, "outro")).toEqual({
      estado: linha.para,
      efeitos: linha.efeitos,
    });
  });

  const foraDeHora: readonly (readonly [string, EstadoEmail, EventoEmail])[] = [
    ["segundo conectar durante o teste não testa de novo", testando, { tipo: "pedido_conectar", entrada: { config: CONFIG, senha: SENHA } }],
    ["teste que termina depois do cancelamento é ignorado", desconectado, { tipo: "teste_ok", mensagens: 1, naoLidas: 0, senha: SENHA, config: CONFIG }],
    ["servidor trocado depois de desconectar é ignorado", desconectado, { tipo: "servidor_trocado", config: OUTRO_SERVIDOR }],
    ["servidor trocado durante o teste de outro conectar é ignorado", testando, { tipo: "servidor_trocado", config: OUTRO_SERVIDOR }],
    ["prazo velho não muda o teste", testando, { tipo: "prazo_vencido" }],
  ];
  test.each(foraDeHora)("%s", (_nome, estado, evento) => {
    expect(transicionarEmail(estado, evento, AGORA, "outro")).toEqual({ estado, efeitos: [] });
  });

  test("o estado nunca carrega a senha", () => {
    const { estado } = transicionarEmail(desconectado, { tipo: "pedido_conectar", entrada: { config: CONFIG, senha: SENHA } }, AGORA, "outro");
    expect(Object.values(estado).some((valor) => valor instanceof Segredo)).toBe(false);
    expect(JSON.stringify(estado)).not.toContain("CANARIO");
  });
});

describe("provedor da conta", () => {
  const gmail: EstadoEmail = { fase: "atencao", problema: { codigo: "email_gmail_senha_de_app", desde: AGORA, detalhe: DETALHE } };

  test.each(["senha_recusada", "senha_de_app_exigida"] as const)("no Gmail, %s vira o problema da senha de app", (motivo) => {
    expect(transicionarEmail(testando, { tipo: "teste_falhou", motivo, detalhe: DETALHE }, AGORA, "gmail")).toEqual({ estado: gmail, efeitos: [] });
    const naSondagem = transicionarEmail(conectado, sondagem({ senha: "presente", resultado: { ok: false, motivo, detalhe: DETALHE } }), AGORA, "gmail");
    expect(naSondagem).toEqual({ estado: gmail, efeitos: [{ tipo: "gravar", estado: gmail }] });
  });

  test("fora do Gmail, a mesma recusa é senha recusada", () => {
    for (const provedor of ["profills", "outro"] as const) {
      expect(problemaDaFalha(provedor, "senha_de_app_exigida")).toBe("email_senha_recusada");
      expect(problemaDaFalha(provedor, "senha_recusada")).toBe("email_senha_recusada");
    }
    expect(problemaDaFalha("gmail", "certificado_invalido")).toBe("email_certificado_invalido");
    expect(problemaDaFalha("gmail", "servidor_inacessivel")).toBe("email_servidor_inacessivel");
  });

  test("a predefinição preenche só o que faltou; outro exige tudo", () => {
    const endereco = "nome@gmail.com" as EnderecoEmail;
    expect(configDoProvedor("gmail", endereco, {})).toEqual({ endereco, servidor: "imap.gmail.com", porta: 993, seguranca: "tls" });
    expect(configDoProvedor("profills", endereco, {})).toEqual({ endereco, servidor: "mail.kinghost.net", porta: 993, seguranca: "tls" });
    expect(configDoProvedor("profills", endereco, { servidor: "imap.outro.test", porta: 143, seguranca: "starttls" })).toEqual({
      endereco,
      servidor: "imap.outro.test",
      porta: 143,
      seguranca: "starttls",
    });
    expect(configDoProvedor("outro", endereco, { servidor: "imap.outro.test", porta: 993 })).toBeNull();
    expect(configDoProvedor("outro", endereco, { servidor: "imap.outro.test", porta: 993, seguranca: "tls" })).not.toBeNull();
  });

  test("o Gmail exige senha de app e aponta onde criá-la; o IMAP da Profills não exige", () => {
    expect(PREDEFINICOES_DE_EMAIL.gmail).toMatchObject({ senhaDeApp: true, ajuda: "https://myaccount.google.com/apppasswords" });
    expect(PREDEFINICOES_DE_EMAIL.profills).toMatchObject({ conferida: true, senhaDeApp: false });
    expect(PREDEFINICOES_DE_EMAIL.outro).toBeNull();
  });
});

describe("servidores para tentar", () => {
  const endereco = "vendedor@profills.test" as EnderecoEmail;
  const naProfills = (servidor: string, porta = 993, seguranca: ConfigEmail["seguranca"] = "tls"): ConfigEmail => ({ endereco, servidor, porta, seguranca });
  const nomes = (configs: readonly ConfigEmail[]) => configs.map((config) => `${config.servidor}:${config.porta}`);

  test("a conta da Profills tenta o padrão e depois o alternativo, nos dois sentidos", () => {
    const servidores = servidoresDoProvedor("profills");
    expect(nomes(servidoresParaTentar(servidores, naProfills("mail.kinghost.net")))).toEqual(["mail.kinghost.net:993", "imap.kinghost.net:993"]);
    expect(nomes(servidoresParaTentar(servidores, naProfills("imap.kinghost.net")))).toEqual(["imap.kinghost.net:993", "mail.kinghost.net:993"]);
    expect(nomes(servidoresParaTentar(servidores, naProfills("MAIL.KingHost.net")))).toEqual(["MAIL.KingHost.net:993", "imap.kinghost.net:993"]);
    expect(servidoresParaTentar(servidores, naProfills("mail.kinghost.net"))[1]).toEqual(naProfills("imap.kinghost.net"));
  });

  test("servidor, porta ou segurança digitados à mão ficam sozinhos", () => {
    const servidores = servidoresDoProvedor("profills");
    for (const config of [naProfills("imap.outro.test"), naProfills("mail.kinghost.net", 143, "starttls"), naProfills("mail.kinghost.net", 993, "starttls")]) {
      expect(servidoresParaTentar(servidores, config)).toEqual([config]);
    }
  });

  test("o Gmail não tem alternativo, e outro não tem predefinição", () => {
    const gmail = { ...naProfills("imap.gmail.com") };
    expect(servidoresParaTentar(servidoresDoProvedor("gmail"), gmail)).toEqual([gmail]);
    expect(servidoresDoProvedor("outro")).toEqual([]);
    expect(servidoresParaTentar(servidoresDoProvedor("outro"), gmail)).toEqual([gmail]);
  });
});
