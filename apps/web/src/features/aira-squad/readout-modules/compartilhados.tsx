/**
 * Módulos do SISTEMA — dado que nenhum método gera e nenhum template declara:
 * o veredito do juiz, que o motor injeta em `data.verificacao` fora do
 * `.context.json`, o roster de experts, que vem de `meta.members`, e o desafio
 * que abriu a sessão, que vem de `meta.question`.
 *
 * Contrato vazio no corpus (`origem: sistema`), e é por isso que são
 * compartilhados entre formas sem tropeçar no "byte a byte" dos outros.
 */

import { ACCORDION_LIST_INSET } from "../components/ExpandableCard";
import { AgentsChips, VerificationSection, VizHeading } from "../components/readout-viz";
import { has, list, text } from "../lib/readout";
import type { DeliverableData, ReadoutData, ReadoutMeta } from "../lib/squad-engine";
import { modulo } from "./types";

export const verificacao = modulo<ReadoutData, Parameters<typeof VerificationSection>[0]>({
  rotulo: "Verificação independente",
  secao: "-",
  aba: "bastidores",
  componente: VerificationSection,
  // Só renderiza quando o quality-gate rodou de fato (ok=true + veredito
  // presente). Fail-soft = sem a seção, como qualquer slot ausente.
  adapter: ({ raw }) => {
    const v = raw.verificacao;
    return v && v.ok && has(v.veredito) ? { verificacao: v } : null;
  },
});

export const expertsDaSessao = modulo<DeliverableData, Parameters<typeof AgentsChips>[0]>({
  rotulo: "Experts na sessão",
  secao: "-",
  aba: "bastidores",
  componente: AgentsChips,
  adapter: ({ raw }) => {
    const members = list(raw.meta?.members).filter((m) => has(m.name));
    return members.length > 0 ? { members } : null;
  },
});

interface DesafioProps {
  pergunta?: string;
  members: ReadoutMeta["members"];
}

/** A abertura da aba Processo para a forma que não tem brief: o desafio como
    o usuário o escreveu, no mesmo destaque do "Como podemos" do comitê
    (`ContextCards`, em `comite.tsx`), e quem o examinou logo abaixo, no recuo
    das linhas de accordion que vêm em seguida. */
function DesafioDaSessao({ pergunta, members }: DesafioProps) {
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>Desafio da sessão</VizHeading>
      {pergunta && (
        <p className="border-l-2 border-accent/30 pl-4 text-base font-medium leading-snug text-foreground">
          {pergunta}
        </p>
      )}
      {members.length > 0 && (
        <div className={ACCORDION_LIST_INSET}>
          <AgentsChips members={members} />
        </div>
      )}
    </section>
  );
}

export const desafioDaSessao = modulo<DeliverableData, DesafioProps>({
  rotulo: "Desafio da sessão",
  secao: "-",
  aba: "processo",
  componente: DesafioDaSessao,
  adapter: ({ limpo }) => {
    const pergunta = text(limpo.meta?.question);
    const members = list(limpo.meta?.members).filter((m) => has(m.name));
    return pergunta || members.length > 0 ? { pergunta, members } : null;
  },
});
