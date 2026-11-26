import type { AttributeChip } from "../types";

/** Rótulo de cada categoria de atributo, como o briefing mostra. */
export const CATEGORY_LABELS: Record<string, string> = {
  demographic: "Demográficos",
  behavioral: "Comportamentais",
  b2b: "Profissional",
};

export const CATEGORY_ORDER = ["demographic", "behavioral", "b2b"] as const;

// "contextual" foi descontinuado como bloco visual no briefing — chips
// herdados do mock são exibidos junto com Comportamentais. "b2b" só
// aparece quando o grupo carrega chips dessa categoria (audience === b2b).
export const normalizeCategory = (category: string) =>
  category === "contextual" ? "behavioral" : category;

export interface AttributeCategoryGroup {
  category: string;
  label: string;
  chips: AttributeChip[];
}

/** Atributos agrupados na ordem do briefing; categoria sem atributo não entra. */
export function groupAttributesByCategory(attributes: AttributeChip[]): AttributeCategoryGroup[] {
  return CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category] ?? category,
    chips: attributes.filter((a) => normalizeCategory(a.category) === category),
  })).filter((g) => g.chips.length > 0);
}
