/**
 * O repertório que um squad ACIONA de cada agente da mesa: os métodos e os dossiês
 * que chegam ao agente em alguma fase do processo, e não tudo o que o card dele
 * declara (usuário, 23/09: "os dossiês e métodos daquele agente são específicos para
 * essa squad").
 *
 * A regra é a do motor, lida em `apps/api-ai-squad/src`:
 * - participa da fase quem ela lista por slug, todos com `todos`, e o sintetizador
 *   do squad com `sintetizador` (`runner.py` `_resolve_members`, `_binda_synthesizer`);
 * - método: o vínculo do card vale na fase quando a primitiva serve um dos modos dele
 *   (`MethodRef.eligible`, `methods.py`); vínculo sem modo, ou primitiva fora da tabela,
 *   vale sempre. `inject.metodos` `false`/`0` corta todos, `N` os N primeiros na ordem
 *   do card;
 * - dossiê: as slices que o card declara, restritas ao dossiê do assento quando o
 *   manifesto o fixa (`dossier.resolve`); `inject.dossie` corta como o dos métodos.
 *
 * ⚠ A tabela de modos é a de `corpus/graph.py` (`_MODOS_DA_PRIMITIVA`), a que a guarda
 * do corpus e o entregável usam. Na corrida o motor lê o modo do arquivo da primitiva, e
 * em 23/09 esse arquivo não existe no corpus: o modo chega vazio e todo método do card
 * passa. A tela mostra a regra declarada, não esse vazamento.
 */

import type { StudioAgent, StudioRecipe, StudioSquadMember } from "./studio-types";

/** Espelho de `_MODOS_DA_PRIMITIVA` (`corpus/graph.py`). Fora dela, não restringe. */
const MODOS_DA_PRIMITIVA: Readonly<Record<string, readonly string[]>> = {
  "frame-challenge": ["opening", "inquiry"],
  "parallel-inquiry": ["inquiry"],
  "parallel-diverge": ["divergence"],
  "anonymous-peer-review": ["critique"],
  "converge-cluster": ["synthesis", "convergence"],
  "converge-decision-matrix": ["convergence"],
  synthesis: ["synthesis"],
};

export interface RepertorioAcionado {
  /** Slugs de método, na ordem do card. */
  metodos: string[];
  /** Slices como `dossie/arquivo-sem-extensao`, na ordem do card. */
  dossies: { dossierSlug: string; slice: string }[];
}

/** `null`/`true` = sem teto; `false`/`0` = nada; `N` = os N primeiros. */
function teto(valor: number | boolean | null | undefined): number | null {
  if (valor === false || valor === 0) return 0;
  if (typeof valor === "number") return valor;
  return null;
}

function participa(participantes: string[], agente: string, sintetizador: string | null): boolean {
  return participantes.some(
    (p) => p === agente || p === "todos" || (p === "sintetizador" && sintetizador === agente),
  );
}

export function repertorioAcionado(
  squad: {
    members: ReadonlyArray<Pick<StudioSquadMember, "agentSlug" | "dossierSlug">>;
    synthesizerAgent: string | null;
  },
  recipe: Pick<StudioRecipe, "phases"> | null,
  agente: Pick<StudioAgent, "slug" | "methodBindings" | "dossierBindings">,
): RepertorioAcionado {
  const metodosDoCard = [...agente.methodBindings].sort((a, b) => a.ordinal - b.ordinal);
  const dossieDoAssento = squad.members.find((m) => m.agentSlug === agente.slug)?.dossierSlug ?? null;
  const slicesDoCard = [...agente.dossierBindings]
    .sort((a, b) => a.ordinal - b.ordinal)
    .filter((b) => !dossieDoAssento || b.dossierSlug === dossieDoAssento)
    .flatMap((b) => b.files.map((f) => ({ dossierSlug: b.dossierSlug, slice: f.replace(/\.md$/i, "") })));

  const metodos = new Set<string>();
  const dossies = new Set<string>();
  const fases = [...(recipe?.phases ?? [])].sort((a, b) => a.ordinal - b.ordinal);
  for (const fase of fases) {
    if (!participa(fase.spec.participants, agente.slug, squad.synthesizerAgent)) continue;
    const modos = MODOS_DA_PRIMITIVA[fase.spec.primitive];
    const elegiveis = metodosDoCard.filter(
      (b) => !modos || b.modes.length === 0 || b.modes.some((m) => modos.includes(m.toLowerCase())),
    );
    const nMetodos = teto(fase.spec.inject?.methods);
    for (const b of nMetodos === null ? elegiveis : elegiveis.slice(0, nMetodos)) metodos.add(b.methodSlug);
    const nDossies = teto(fase.spec.inject?.dossier);
    for (const s of nDossies === null ? slicesDoCard : slicesDoCard.slice(0, nDossies)) {
      dossies.add(`${s.dossierSlug}/${s.slice}`);
    }
  }
  return {
    metodos: metodosDoCard.map((b) => b.methodSlug).filter((slug) => metodos.has(slug)),
    dossies: slicesDoCard.filter((s) => dossies.has(`${s.dossierSlug}/${s.slice}`)),
  };
}
