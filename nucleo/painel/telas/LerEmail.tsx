import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type { DuvidaDeEmail, EmailParaOPainel, ErroOperacao, ItemDeEsperandoDeEmail, ItemDeResponderDeEmail } from "../../dominio";
import { Button } from "@/components/ui/button";
import { AlertaDeErro, Selo } from "../cartoes/Cartao";
import { NOMES_DOS_SINAIS, avisoDasMarcas, avisoDosEmailsSemLugar, emailsDaGaveta, partesDoTexto, tituloDoEmail } from "../conversas";
import { momento } from "../tempo";
import { CabecalhoDaGaveta, CampoDaFicha, CorpoDaGaveta, Ficha, RodapeDaGaveta, type PassoDaLista } from "./Gaveta";
import { useEscolhaDoCliente, type AcoesDaGavetaDaConversa, type EscolhaNaGaveta, type Escolheu } from "./GavetasDasConversas";
import { SelosDaConversa, api } from "./comum";
import { TextoDaMensagem, TextoMarcado } from "./TextoMarcado";

export type Lido = { readonly tipo: "ok"; readonly email: EmailParaOPainel } | { readonly tipo: "erro"; readonly erro: ErroOperacao };

/**
 * Lê cada e-mail na hora pela rota do painel. O texto fica só neste estado e some quando a gaveta
 * fecha: nada vai ao banco, ao `localStorage`, ao `sessionStorage` nem ao hash.
 */
function useEmails(conta: string, ids: readonly string[], tentativa: number): ReadonlyMap<string, Lido> {
  const [lidos, setLidos] = useState<ReadonlyMap<string, Lido>>(new Map());
  const chave = ids.join(",");

  useEffect(() => {
    let valendo = true;
    setLidos(new Map());
    for (const id of ids) {
      void api.corpoDoEmail(conta, id).then((resposta) => {
        if (!valendo) return;
        const lido: Lido = resposta.ok ? { tipo: "ok", email: resposta.dados } : { tipo: "erro", erro: resposta.erro };
        setLidos((atuais) => new Map(atuais).set(id, lido));
      });
    }
    return () => {
      valendo = false;
    };
  }, [conta, chave, tentativa]);

  return lidos;
}

/**
 * Um e-mail lido: remetente, quando chegou e assunto numa ficha, e o texto. Com sinal, a parte suspeita
 * fica à vista só do vendedor, com cada invisível marcado.
 */
export function UmEmail({ email, agora }: { email: EmailParaOPainel; agora: Date }) {
  const partes = partesDoTexto([email.assunto, email.nomeDoRemetente, email.texto].filter((texto) => texto !== null).join("\n"));
  const aviso = avisoDasMarcas(partes, "e-mail");
  const quando = momento(email.em, agora);
  return (
    <section className="flex flex-col gap-3">
      <Ficha>
        <CampoDaFicha rotulo="De">
          {email.nomeDoRemetente !== null && (
            <>
              <TextoMarcado texto={email.nomeDoRemetente} />
              {" · "}
            </>
          )}
          {email.de}
        </CampoDaFicha>
        <CampoDaFicha rotulo="Recebido">{quando.charAt(0).toUpperCase() + quando.slice(1)}</CampoDaFicha>
        <CampoDaFicha rotulo="Assunto">{email.assunto === null ? "Sem assunto" : <TextoMarcado texto={email.assunto} />}</CampoDaFicha>
      </Ficha>
      {email.sinais.length > 0 && (
        <>
          <p className="text-sm leading-snug text-muted-foreground">A Secretária escondeu do agente a parte suspeita deste e-mail. Você pode ler. Ele não.</p>
          <div className="flex flex-wrap gap-1.5">
            {email.sinais.map((sinal) => (
              <Selo key={sinal} tom="atencao" texto={NOMES_DOS_SINAIS[sinal]} />
            ))}
          </div>
        </>
      )}
      {email.origem === "nenhum" ? <p className="text-sm text-muted-foreground">Este e-mail não tem texto.</p> : <TextoDaMensagem texto={email.texto} />}
      {email.cortado && <p className="text-sm leading-snug text-muted-foreground">O e-mail é maior do que a Secretária mostra. Leia o resto no seu programa de e-mail.</p>}
      {aviso !== null && <p className="text-sm leading-snug text-muted-foreground">{aviso}</p>}
    </section>
  );
}

/** A linha de Responder ou de Esperando cliente, ou o contato de Qual cliente? com a conversa guardada. */
type ItemDaGaveta = ItemDeResponderDeEmail | ItemDeEsperandoDeEmail | Exclude<DuvidaDeEmail, { readonly id: null }>;

function idsDaGaveta(item: ItemDaGaveta) {
  return emailsDaGaveta("mensagens_em_quarentena" in item ? item : { ultimo_email: item.ultimo_email });
}

/** A gaveta "Ver e-mail": cada e-mail é lido na hora, do mais antigo para o mais novo. O vendedor lê, e nada libera o texto ao agente. */
export function LerEmail({ item, passo, acoes, escolheu, fechar }: { item: ItemDaGaveta; passo: PassoDaLista | null; acoes: AcoesDaGavetaDaConversa } & Escolheu) {
  const [tentativa, setTentativa] = useState(0);
  const lidos = useEmails(item.conta.id, idsDaGaveta(item).ids, tentativa);
  const escolha = useEscolhaDoCliente(item, escolheu, fechar);
  return <ConteudoDoLerEmail item={item} lidos={lidos} tentarDeNovo={() => setTentativa((n) => n + 1)} passo={passo} acoes={acoes} escolha={escolha} />;
}

/**
 * O que a gaveta mostra com os e-mails já lidos. Com erro, "Tentar de novo" lê todos outra vez; as ações da
 * conversa vêm depois. Na conversa sem cliente, a escolha vem embaixo dos e-mails, como na do WhatsApp.
 */
export function ConteudoDoLerEmail({
  item,
  lidos,
  tentarDeNovo,
  passo = null,
  acoes,
  escolha = null,
}: {
  item: ItemDaGaveta;
  lidos: ReadonlyMap<string, Lido>;
  tentarDeNovo: () => void;
  passo?: PassoDaLista | null;
  acoes: AcoesDaGavetaDaConversa;
  escolha?: EscolhaNaGaveta | null;
}) {
  const { ids, semLugar } = idsDaGaveta(item);
  const agora = new Date();
  const faltam = ids.some((id) => !lidos.has(id));
  const comErro = [...lidos.values()].some((lido) => lido.tipo === "erro");
  const semLugarNaGaveta = avisoDosEmailsSemLugar(semLugar);
  const ambiguo = item.vinculo === "ambiguo";
  return (
    <>
      <CabecalhoDaGaveta titulo={tituloDoEmail(item)} apoio={`E-mail na conta ${item.conta.rotulo}`} passo={passo}>
        {(ambiguo || item.em_quarentena) && <SelosDaConversa ambiguo={ambiguo} emQuarentena={item.em_quarentena} />}
      </CabecalhoDaGaveta>
      <CorpoDaGaveta>
        {ids.map((id) => {
          const lido = lidos.get(id);
          if (lido === undefined) return null;
          return lido.tipo === "ok" ? <UmEmail key={id} email={lido.email} agora={agora} /> : <AlertaDeErro key={id} erro={lido.erro} />;
        })}
        {faltam && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            Abrindo o e-mail.
          </p>
        )}
        {semLugarNaGaveta !== null && <p className="text-sm leading-snug text-muted-foreground">{semLugarNaGaveta}</p>}
        {escolha?.secao}
        <p className="text-sm leading-snug text-muted-foreground">O texto é lido na hora e não fica guardado na Secretária. Links e imagens não abrem aqui.</p>
      </CorpoDaGaveta>
      <RodapeDaGaveta esquerda={acoes.esquerda}>
        {comErro && (
          <Button variant="outline" disabled={faltam} onClick={tentarDeNovo}>
            Tentar de novo
          </Button>
        )}
        {escolha === null ? acoes.direita : escolha.confirmar}
      </RodapeDaGaveta>
    </>
  );
}
