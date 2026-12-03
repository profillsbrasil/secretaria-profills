import { describe, expect, test } from "bun:test";
import { chaveDoServidor, emEsperaAte, esperaAposFalha, type ConfigEmail, type EnderecoEmail, type Instante } from "./index";

const AGORA = "2026-12-03T12:00:00.000Z" as Instante;
const minutos = (n: number) => new Date(Date.parse(AGORA) + n * 60_000).toISOString() as Instante;

describe("chave do servidor", () => {
  test("é host e porta, sem diferença de maiúscula; outra porta é outro servidor", () => {
    const config: ConfigEmail = { endereco: "a@b.test" as EnderecoEmail, servidor: "imap.gmail.com", porta: 993, seguranca: "tls" };
    expect(chaveDoServidor({ servidor: "IMAP.KingHost.net", porta: 993 })).toBe(chaveDoServidor({ servidor: "imap.kinghost.net", porta: 993 }));
    expect<string>(chaveDoServidor({ servidor: "imap.kinghost.net", porta: 993 })).toBe("imap.kinghost.net:993");
    expect(chaveDoServidor({ servidor: "imap.kinghost.net", porta: 143 })).not.toBe(chaveDoServidor({ servidor: "imap.kinghost.net", porta: 993 }));
    expect<string>(chaveDoServidor(config)).toBe("imap.gmail.com:993");
  });
});

describe("espera depois de uma falha", () => {
  test("cresce 2, 15, 30 e 60 minutos, e fica em 60", () => {
    const esperas: number[] = [];
    let espera = null as ReturnType<typeof esperaAposFalha> | null;
    for (let falha = 0; falha < 6; falha += 1) {
      espera = esperaAposFalha(espera, AGORA);
      esperas.push((Date.parse(espera.ate) - Date.parse(AGORA)) / 60_000);
    }
    expect(esperas).toEqual([2, 15, 30, 60, 60, 60]);
    expect(espera?.falhas).toBe(6);
  });

  test("a espera vencida ainda conta as falhas seguidas", () => {
    const primeira = esperaAposFalha(null, AGORA);
    expect(esperaAposFalha(primeira, minutos(10))).toEqual({ falhas: 2, ate: minutos(25) });
  });

  test("vale até o instante de fim, sem incluí-lo", () => {
    const espera = esperaAposFalha(null, AGORA);
    expect(emEsperaAte(espera, AGORA)).toBe(minutos(2));
    expect(emEsperaAte(espera, minutos(1))).toBe(minutos(2));
    expect(emEsperaAte(espera, minutos(2))).toBeNull();
    expect(emEsperaAte(null, AGORA)).toBeNull();
  });
});
