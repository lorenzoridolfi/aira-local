/**
 * Squads da biblioteca a partir do JSON do protótipo (spec `squads-do-json-na-biblioteca`).
 *
 * Substitui `useLibrarySquads` como fonte da aba Squads: em vez de buscar
 * `GET /squad/catalog/library-squads`, lê `src/mocks/squad-screen-data.json` — o retrato
 * que o `aira-demo-febraban` exporta dos seus mocks. Os dois times do arquivo são os
 * mesmos que o corpus serve hoje (`crew_data/squads/` tem exatamente esses manifestos),
 * com membros e lead conferidos um a um.
 *
 * Mantém o contrato de `LibrarySquads` inteiro para a troca ser um import só em
 * `LibraryView`. O hook original segue vivo e testado — `LibraryViewLegacy` ainda o usa.
 */

import squadScreenData from "@/mocks/squad-screen-data.json";

import type { Expert, ExpertSquad } from "../types";
import type { LibrarySquad } from "./squad-catalog";
import type { LibrarySquads } from "./use-library-squads";

/**
 * Slug do motor e receita por time, lidos de `crew_data/squads/*.yaml` (campo `recipe` e
 * nome do arquivo). Não são derivados do id nem inventados: o `engineSlug` é o que a
 * Triagem envia no POST de sessão, então um palpite aqui executaria a receita errada se
 * algum dia alguém passasse a ler esses campos daqui.
 */
const ENGINE_BY_SQUAD_ID: Record<string, { engineSlug: string; recipe: string }> = {
  "squad-opportunity-committee": {
    engineSlug: "opportunity-committee",
    recipe: "opportunity-committee",
  },
  "squad-impact-simulation": {
    engineSlug: "simulacao-de-impactos",
    recipe: "crisis-committee",
  },
};

/** Time sem slug conhecido entra na vitrine com os campos vazios: a aba Squads não lê
    nenhum dos dois, e sumir com o card seria pior que exibi-lo sem a receita. */
const NO_ENGINE = { engineSlug: "", recipe: "" };

/**
 * O lead do JSON permanece em `members`, e é o `leadId` do JSON que vai para a tela.
 *
 * O manifesto do corpus separa os dois (`orchestrator.title` + 6 `members`), e a vitrine
 * chegou a espelhar isso — mas a decisão de produto é que o orquestrador CONTA como membro:
 * ele produz o readout do time, então some do "N membros" seria descrever o time errado.
 * A divergência de contagem com `crew_data/squads/*.yaml` (7 aqui, 6 lá) é deliberada e
 * está registrada na spec `squads-do-json-na-biblioteca`.
 *
 * Manter o lead como membro também é o que preserva o entregável final: `squadSkillsFor`
 * só escopa por `skillIds` quando o expert É membro. Fora da lista, o orquestrador ofereceria
 * TODAS as habilidades e `squadFinalDeliverable` elegeria a primeira do catálogo
 * (`readout-ideation`) para os dois times — o readout errado.
 */
function toLibrarySquad(squad: ExpertSquad): LibrarySquad {
  return { ...squad, ...(ENGINE_BY_SQUAD_ID[squad.id] ?? NO_ENGINE) };
}

/* Congelados no módulo, não montados no hook: `squadExpertPool` e o efeito de seed têm
   estes arrays em deps, e uma referência nova a cada render os re-executaria à toa.
   Mesmo motivo dos `NO_SQUADS`/`NO_ORCHESTRATORS` em use-library-squads.ts. */
const SQUADS: LibrarySquad[] = (squadScreenData.squads as ExpertSquad[]).map(toLibrarySquad);
/* Resolvem tanto os membros quanto o `leadId` — o lead é um deles. Sem esta lista o card
   perde gente EM SILÊNCIO (`experts.find` → undefined). */
const ORCHESTRATORS: Expert[] = squadScreenData.experts as Expert[];

/**
 * Mesma forma de `useLibrarySquads`, sem rede. `loading` nasce falso e `error` nulo — o
 * JSON é síncrono, então os ramos de carregando e de erro da aba nunca disparam.
 */
export function useJsonLibrarySquads(): LibrarySquads {
  return { squads: SQUADS, orchestrators: ORCHESTRATORS, loading: false, error: null };
}
