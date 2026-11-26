/**
 * Parsers puros para `AttributeChip.value`. Nunca lançam — em falha,
 * retornam valor "vazio" (null ou []) e quem chama decide o fallback.
 */

import { exibirValores, lerValores } from "@/features/review/lib/chip-values";

const PERCENT_REGEX = /\((\d+(?:[.,]\d+)?)%\)/;
const COUNT_REGEX = /\((\d+)\)\s*$/;

/**
 * Sequências ordinais conhecidas (PT-BR). Quando todos os labels de um
 * list+% caem em uma delas, o chart vira `ordinal-bar` ordenado por nivel;
 * caso contrario, vira `percent-bar` (horizontal, com numero absoluto primeiro).
 */
const ORDINAL_SETS: readonly string[][] = [
  ["Alto", "Médio", "Baixo"],
  ["Alta", "Média", "Baixa"],
  ["Contínua", "Pontual", "Rara"],
  ["Frequente", "Ocasional", "Raro"],
  ["Sempre", "Às vezes", "Nunca"],
  ["Intenso", "Moderado", "Leve"],
] as const;

/** Retorna o set ordinal (alto → baixo) que contém todos os labels, ou null. */
export function findOrdinalSet(labels: string[]): readonly string[] | null {
  if (labels.length < 2) return null;
  for (const set of ORDINAL_SETS) {
    if (labels.every((l) => set.includes(l))) return set;
  }
  return null;
}

export function hasPercent(value: string): boolean {
  return PERCENT_REGEX.test(value);
}

export function hasCount(value: string): boolean {
  if (!value || hasPercent(value)) return false;
  const items = lerValores(value);
  if (items.length === 0) return false;
  return items.every((item) => COUNT_REGEX.test(item));
}

export function parseCountList(value: string): { label: string; count: number }[] {
  if (!value) return [];
  const items = lerValores(value);
  const result: { label: string; count: number }[] = [];
  for (const item of items) {
    const match = item.match(COUNT_REGEX);
    if (!match) continue;
    const label = item.replace(COUNT_REGEX, "").trim();
    const n = Number.parseInt(match[1], 10);
    if (!label || Number.isNaN(n)) continue;
    result.push({ label, count: n });
  }
  return result;
}

export function parsePercentList(value: string): { label: string; value: number }[] {
  if (!value) return [];
  const items = lerValores(value);
  const result: { label: string; value: number }[] = [];
  for (const item of items) {
    const match = item.match(PERCENT_REGEX);
    if (!match) continue;
    const label = item.replace(PERCENT_REGEX, "").trim();
    const num = Number.parseFloat(match[1].replace(",", "."));
    if (!label || Number.isNaN(num)) continue;
    result.push({ label, value: num });
  }
  return result;
}

export function parseRange(raw: string): { min: string; max: string } | null {
  const value = exibirValores(raw);
  if (!value) return null;
  const match = value.match(/^(.+?)\s*–\s*(.+)$/) ?? value.match(/^(\S+)\s*-\s*(\S+.*)$/);
  if (!match) return null;
  const min = match[1].trim();
  const max = match[2].trim();
  if (!min || !max) return null;
  return { min, max };
}

export function parsePlainList(value: string): string[] {
  if (!value) return [];
  return lerValores(value);
}
