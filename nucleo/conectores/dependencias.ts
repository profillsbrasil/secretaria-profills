import type { Ambiente } from "../ambiente";
import type { BancoAberto } from "../banco";
import type { Cofre } from "../cofre";
import type { ProvedorEmail, ServidorImap } from "../dominio";
import type { Supervisor } from "../processos";
import type { Registro } from "../registro";
import type { PortaoDoEmail } from "./email/portao";
import type { Temporizador } from "./motor";

/** O que cada casca recebe. Nada aqui é global: o teste monta as mesmas peças com falsos. */
export interface Dependencias {
  readonly ambiente: Ambiente;
  readonly banco: BancoAberto;
  readonly cofre: Cofre;
  readonly supervisor: Supervisor;
  readonly registro: Registro;
  readonly armar: Temporizador;
  /** Um por processo: toda conexão IMAP passa por ele, de qualquer conta. */
  readonly portaoDoEmail: PortaoDoEmail;
  /** Os servidores da predefinição de cada provedor: `servidoresDoProvedor`, ou os IMAP falsos do teste. */
  readonly servidoresDoEmail: (provedor: ProvedorEmail) => readonly ServidorImap[];
  /** Teto de e-mails pedidos por pasta e por rodada. Sem ele, `TETO_POR_PASTA`. Só o teste troca. */
  readonly tetoDeEmailPorPasta?: number;
}
