import { describe, expect, test } from "bun:test";
import { CONECTORES_UNICOS, PROBLEMAS, acoesPossiveis, instante, type EstadoPainel } from "../dominio";
import { controleDaAcao, descrever, erroQueAcrescenta, progresso, textoDoAnel } from "./descrever";
import { NOMES_DAS_CENAS, montarCena } from "./dev/cenas";
import { restante } from "./tempo";

const agora = new Date("2026-11-11T12:00:00Z");
const cenas: readonly (readonly [string, EstadoPainel])[] = NOMES_DAS_CENAS.map((nome) => [nome, montarCena(nome, agora)!]);

describe("todas as cenas do painel", () => {
  test.each(cenas)("%s: cada cartão tem frase, ação e controle para cada ação", (_nome, estado) => {
    const cartoes = [
      ...CONECTORES_UNICOS.map((id) => ({ id, ...estado.conectores[id] })),
      ...estado.email.contas.map((conta) => ({ id: "email" as const, estado: conta.estado, acoes: conta.acoes })),
    ];
    for (const { id, estado: doConector, acoes } of cartoes) {
      const descricao = descrever(id, doConector as never, agora);
      expect(descricao.frase.length).toBeGreaterThan(10);
      expect(descricao.frase.endsWith(".")).toBe(true);
      expect(acoes.length).toBeGreaterThan(0);
      expect(acoes).toEqual([...acoesPossiveis(doConector)]);
      for (const acao of acoes) expect(controleDaAcao(id, acao)).toBeString();
      if (doConector.fase === "atencao") {
        expect(descricao.proximoPasso).toBe(PROBLEMAS[doConector.problema.codigo].acao);
        expect(descricao.pedido).toBe(PROBLEMAS[doConector.problema.codigo].pedidoAoAgente);
      } else expect(descricao.pedido).toBeNull();
    }
  });

  test("o progresso conta só WhatsApp e CRM: o e-mail é opcional", () => {
    expect(progresso(montarCena("tudo-desconectado", agora)!)).toEqual({ conectados: 0, total: 2 });
    expect(progresso(montarCena("dois-de-tres", agora)!)).toEqual({ conectados: 2, total: 2 });
    expect(progresso(montarCena("tudo-conectado", agora)!)).toEqual({ conectados: 2, total: 2 });
    expect(montarCena("dois-de-tres", agora)!.onboardingCompleto).toBe(true);
    expect(montarCena("tudo-conectado", agora)!.onboardingCompleto).toBe(true);
  });
});

describe("texto de cada estado", () => {
  const estado = (nome: string) => montarCena(nome, agora)!;

  test("confirmar conta mostra só o final do telefone", () => {
    const descricao = descrever("whatsapp", estado("whatsapp-confirmar-conta").conectores.whatsapp.estado, agora);
    expect(descricao.identidade).toBe("Telefone terminado em 4321");
  });

  test("e-mail conectado mostra a caixa de entrada; o endereço sai da conta", () => {
    const [conta] = estado("email-conectado").email.contas;
    const descricao = descrever("email", conta!.estado, agora);
    expect(conta?.config.endereco as string | undefined).toBe("vendedor@exemplo.com.br");
    expect(descricao.detalhes[0]).toBe("1.250 mensagens na caixa de entrada, 7 não lidas.");
  });
});

describe("tempo no fuso de Brasília", () => {

  test("restante conta para trás e some no fim do prazo", () => {
    expect(restante(instante(new Date(agora.getTime() + 151_000)), agora)).toBe("2 min 31 s");
    expect(restante(instante(new Date(agora.getTime() + 45_000)), agora)).toBe("45 s");
    expect(restante(instante(agora), agora)).toBeNull();
  });
});

describe("textoDoAnel", () => {
  test("a contagem real no padrão BR, no singular e no plural, sem porcentagem", () => {
    expect(textoDoAnel(0)).toEqual({ numero: "0", unidade: "mensagens", rotuloAcessivel: "0 mensagens copiadas" });
    expect(textoDoAnel(1)).toEqual({ numero: "1", unidade: "mensagem", rotuloAcessivel: "1 mensagem copiada" });
    expect(textoDoAnel(1250)).toEqual({ numero: "1.250", unidade: "mensagens", rotuloAcessivel: "1.250 mensagens copiadas" });
  });
});

describe("o erro da última ação no cartão", () => {
  const semBinario = { fase: "atencao", problema: { codigo: "whatsapp_binario_ausente", desde: instante(agora) }, conta: null } as const;
  const erroDoTestar = { codigo: "whatsapp_binario_ausente", mensagem: PROBLEMAS.whatsapp_binario_ausente.mensagem, acao: PROBLEMAS.whatsapp_binario_ausente.acao } as const;

  test("o Testar que esbarra no mesmo problema não repete o aviso que o cartão já mostra", () => {
    expect(erroQueAcrescenta(erroDoTestar, semBinario)).toBeNull();
  });

  test("outro erro, ou o mesmo código fora da atenção, aparece", () => {
    const outro = { codigo: "interno", mensagem: "Algo falhou dentro da Secretária.", acao: "Tente de novo." } as const;
    expect(erroQueAcrescenta(outro, semBinario)).toBe(outro);
    expect(erroQueAcrescenta(erroDoTestar, { fase: "desconectado" })).toBe(erroDoTestar);
    expect(erroQueAcrescenta(null, semBinario)).toBeNull();
  });
});
