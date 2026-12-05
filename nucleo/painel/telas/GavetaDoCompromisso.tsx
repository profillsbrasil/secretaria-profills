import { useEffect, useRef } from "react";
import type { Compromisso } from "../../dominio";
import { Button } from "@/components/ui/button";
import { nomeDoTipoDeCompromisso } from "../aprovar";
import { horaDe } from "../meu-dia";
import { CabecalhoDaGaveta, CampoDaFicha, CorpoDaGaveta, Ficha, Gaveta, RodapeDaGaveta, type PassoDaLista } from "./Gaveta";

export function MioloDoCompromisso({ compromisso, passo, fechar }: { compromisso: Compromisso; passo: PassoDaLista | null; fechar: () => void }) {
  const fim = compromisso.fim === null ? "" : ` até ${horaDe(compromisso.fim)}`;
  return (
    <>
      <CabecalhoDaGaveta tipo="Compromisso, no CRM" titulo={compromisso.titulo} passo={passo} />
      <CorpoDaGaveta>
        <Ficha>
          <CampoDaFicha rotulo="Quando">{`Hoje, ${horaDe(compromisso.inicio)}${fim}`}</CampoDaFicha>
          {compromisso.cliente !== null && <CampoDaFicha rotulo="Cliente">{compromisso.cliente.nome}</CampoDaFicha>}
          <CampoDaFicha rotulo="Tipo">{nomeDoTipoDeCompromisso(compromisso.tipo)}</CampoDaFicha>
        </Ficha>
        <p className="leading-snug text-muted-foreground">A agenda é a do CRM. Para marcar ou mudar um compromisso, peça ao seu agente.</p>
      </CorpoDaGaveta>
      <RodapeDaGaveta>
        <Button variant="outline" onClick={fechar}>
          Fechar
        </Button>
      </RodapeDaGaveta>
    </>
  );
}

/**
 * A gaveta de um compromisso da agenda de hoje. Lê da leitura do Meu dia, sem chamar o CRM; o compromisso que
 * sai da agenda numa sincronização leva a gaveta junto.
 */
export function GavetaDoCompromisso({ id, agenda, passo, fechar }: { id: number | null; agenda: readonly Compromisso[]; passo: PassoDaLista | null; fechar: () => void }) {
  const compromisso = id === null ? null : (agenda.find((item) => item.id === id) ?? null);
  const ultimo = useRef<Compromisso | null>(null);
  if (compromisso !== null) ultimo.current = compromisso;
  const mostrado = compromisso ?? ultimo.current;

  useEffect(() => {
    if (id !== null && compromisso === null) fechar();
  }, [id, compromisso, fechar]);

  return (
    <Gaveta aberta={compromisso !== null} fechar={fechar}>
      {mostrado !== null && <MioloDoCompromisso compromisso={mostrado} passo={compromisso === null ? null : passo} fechar={fechar} />}
    </Gaveta>
  );
}
