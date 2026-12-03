import { eq } from "drizzle-orm";
import type { ChaveDoServidor, EsperaDoServidor, Instante } from "../dominio";
import type { BancoAberto } from "./abrir";
import { emailServidorEspera } from "./esquema";

/** As esperas gravadas, vencidas ou não: a falha seguinte conta a partir delas. */
export function lerEsperasDosServidores(banco: BancoAberto): ReadonlyMap<ChaveDoServidor, EsperaDoServidor> {
  const linhas = banco.db.select().from(emailServidorEspera).all();
  return new Map(linhas.map((linha) => [linha.servidor as ChaveDoServidor, { falhas: linha.falhas, ate: linha.ate as Instante }]));
}

export function gravarEsperaDoServidor(banco: BancoAberto, servidor: ChaveDoServidor, espera: EsperaDoServidor): void {
  banco.db
    .insert(emailServidorEspera)
    .values({ servidor, ...espera })
    .onConflictDoUpdate({ target: emailServidorEspera.servidor, set: espera })
    .run();
}

export function apagarEsperaDoServidor(banco: BancoAberto, servidor: ChaveDoServidor): void {
  banco.db.delete(emailServidorEspera).where(eq(emailServidorEspera.servidor, servidor)).run();
}
