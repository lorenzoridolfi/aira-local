import type { StudioRecipe, StudioRecipeRole, StudioSquad } from "../lib/studio-types";

/**
 * O squad como está na tela, no formato que o `Sugerir squad` manda ao motor
 * (`POST /squad/studio/propose`, campo `squad`, AD-49 do api-ai-squad).
 *
 * O motor decide o modo pelo que recebe: sem fases, compõe do zero mantendo os
 * agentes já sentados; com fases e assento vago, completa só os vagos; com fases e
 * nenhum vago, devolve o squad como veio.
 *
 * ## De onde vem o assento vago
 *
 * O rascunho não guarda assento sem agente ("sem agente, sem assento", 26/10,
 * `lib/assentos-vagos.ts`): escolher um processo traz as fases sem os papéis que a
 * mesa não ocupa. O que falta está no processo de ORIGEM, que segue inteiro no
 * acervo. Vago = papel do processo de origem que o rascunho não tem (decisão de
 * 02/11). Processo autorado do zero não tem origem, e então não há vago.
 *
 * A posição na lista de assentos é a identidade do assento (D-9): as fases apontam
 * para ela, e a resposta do motor volta na mesma ordem.
 */

export interface AssentoDaTela {
  agente: string | null;
  foco: string;
  arquetipo: string;
}

export interface FaseDaTela {
  slug: string;
  nome: string;
  primitiva: string;
  participantes: number[];
}

/** Um assento vago: a posição dele no pedido, o papel do processo de origem e as
    fases do rascunho em que esse papel entrava. */
export interface VagoDaTela {
  indice: number;
  papel: StudioRecipeRole;
  fases: string[];
}

export interface SquadDaTela {
  assentos: AssentoDaTela[];
  fases: FaseDaTela[];
  vagos: VagoDaTela[];
}

export type ModoDaTela = "compor" | "completar" | "completo";

/** O processo de onde o rascunho veio: a cópia aponta para ele em `origem`; o
    processo do acervo escolhido e ainda não copiado é ele mesmo, na versão do acervo. */
function processoDeOrigem(
  recipe: StudioRecipe,
  recipes: readonly StudioRecipe[],
  receitaPropria: string,
): StudioRecipe | null {
  const slug = recipe.origem && recipe.origem !== recipe.slug ? recipe.origem : null;
  if (slug) return recipes.find((r) => r.slug === slug) ?? null;
  if (recipe.slug === receitaPropria) return null;
  return recipes.find((r) => r.slug === recipe.slug) ?? null;
}

const porOrdem = <T extends { ordinal: number }>(itens: readonly T[]) =>
  [...itens].sort((a, b) => a.ordinal - b.ordinal);

/** `null` quando não há o que preservar (rascunho em branco): o pedido vai como antes. */
export function squadDaTela(
  squad: StudioSquad,
  recipe: StudioRecipe,
  recipes: readonly StudioRecipe[],
  receitaPropria: string,
): SquadDaTela | null {
  const assentos: AssentoDaTela[] = [];
  const indicesDoPapel = new Map<string, number[]>();
  const anotar = (roleId: string, indice: number) =>
    indicesDoPapel.set(roleId, [...(indicesDoPapel.get(roleId) ?? []), indice]);

  for (const papel of porOrdem(recipe.roles)) {
    for (const membro of porOrdem(squad.members.filter((m) => m.role === papel.roleId))) {
      anotar(papel.roleId, assentos.length);
      assentos.push({ agente: membro.agentSlug, foco: papel.hint ?? "", arquetipo: papel.archetype ?? "" });
    }
  }
  const ocupados = assentos.map((_, i) => i);

  const origem = processoDeOrigem(recipe, recipes, receitaPropria);
  const fasesDaOrigem = new Map((origem?.phases ?? []).map((f) => [f.phaseId, f.spec.participants]));
  const temPapel = new Set(recipe.roles.map((r) => r.roleId));
  const vagos: VagoDaTela[] = [];
  for (const papel of porOrdem(origem?.roles ?? [])) {
    if (temPapel.has(papel.roleId)) continue;
    const indice = assentos.length;
    anotar(papel.roleId, indice);
    assentos.push({ agente: null, foco: papel.hint ?? "", arquetipo: papel.archetype ?? "" });
    const fases = recipe.phases
      .filter((f) => f.spec.primitive !== "synthesis")
      .filter((f) => {
        const daOrigem = fasesDaOrigem.get(f.phaseId) ?? [];
        return daOrigem.includes("all") || daOrigem.includes(papel.roleId);
      })
      .map((f) => f.phaseId);
    vagos.push({ indice, papel, fases });
  }

  if (recipe.phases.length === 0 && squad.members.length === 0) return null;

  const fases: FaseDaTela[] = porOrdem(recipe.phases).map((f) => {
    const daTela = f.spec.participants.includes("all")
      ? ocupados
      : f.spec.participants.flatMap((p) => indicesDoPapel.get(p) ?? []);
    const novos = vagos.filter((v) => v.fases.includes(f.phaseId)).map((v) => v.indice);
    return {
      slug: f.phaseId,
      nome: f.spec.name ?? "",
      primitiva: f.spec.primitive ?? "",
      participantes: [...new Set([...daTela, ...novos])],
    };
  });
  return { assentos, fases, vagos };
}

/** O mesmo critério do motor (`compose_mode`), para a tela saber o que esperar. */
export function modoDaTela(squad: SquadDaTela | null | undefined): ModoDaTela {
  if (!squad || squad.fases.length === 0) return "compor";
  return squad.assentos.some((a) => a.agente === null) ? "completar" : "completo";
}

/** O corpo do campo `squad`, sem o que é só da tela. */
export function corpoDoSquad(squad: SquadDaTela) {
  return { assentos: squad.assentos, fases: squad.fases };
}
