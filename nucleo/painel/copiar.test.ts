import { describe, expect, test } from "bun:test";
import { copiarMensagem, type AmbienteDaCopia } from "./copiar";

function ambiente(partes: { escrever?: AmbienteDaCopia["escrever"]; copiarSelecao?: () => boolean }) {
  const chamadas: string[] = [];
  const falso: AmbienteDaCopia = {
    escrever:
      partes.escrever === undefined
        ? null
        : async (texto) => {
            chamadas.push(`escrever:${texto}`);
            await partes.escrever?.(texto);
          },
    selecionar: () => chamadas.push("selecionar"),
    copiarSelecao: () => {
      chamadas.push("copiarSelecao");
      return partes.copiarSelecao?.() ?? false;
    },
  };
  return { falso, chamadas };
}

describe("Copiar mensagem", () => {
  test("com a área de transferência, copia direto e não mexe na seleção", async () => {
    const { falso, chamadas } = ambiente({ escrever: async () => {} });
    expect(await copiarMensagem("Instale.", falso)).toBe("copiada");
    expect(chamadas).toEqual(["escrever:Instale."]);
  });

  test("sem a área de transferência, seleciona e tenta o caminho antigo do navegador", async () => {
    const { falso, chamadas } = ambiente({ copiarSelecao: () => true });
    expect(await copiarMensagem("Instale.", falso)).toBe("copiada");
    expect(chamadas).toEqual(["selecionar", "copiarSelecao"]);
  });

  test("a área de transferência que recusa cai na seleção", async () => {
    const { falso, chamadas } = ambiente({
      escrever: async () => {
        throw new Error("negado");
      },
      copiarSelecao: () => true,
    });
    expect(await copiarMensagem("Instale.", falso)).toBe("copiada");
    expect(chamadas).toEqual(["escrever:Instale.", "selecionar", "copiarSelecao"]);
  });

  test("sem nenhum jeito de copiar, a mensagem fica selecionada para o botão direito do mouse", async () => {
    expect(await copiarMensagem("Instale.", ambiente({}).falso)).toBe("selecionada");
    const quebrado = ambiente({
      copiarSelecao: () => {
        throw new Error("sem suporte");
      },
    });
    expect(await copiarMensagem("Instale.", quebrado.falso)).toBe("selecionada");
  });
});
