/**
 * tags-store — catálogo local de tags de grupos de personas.
 *
 * Mantém em localStorage a lista de tags já usadas pelo usuário em
 * qualquer grupo, para sugerir no dropdown de tag do briefing.
 *
 * Contrato simples para trocar por backend depois: `getKnownTags()` e
 * `addKnownTag(tag)` são as únicas funções públicas. Internamente usa
 * um único key JSON com array de strings trim-unique-case-sensitive.
 */

const STORAGE_KEY = "aira:known-tags";

function read(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

function write(tags: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tags));
  } catch {
    // localStorage indisponível (modo privado, etc.) — ignora silenciosamente
  }
}

/** Retorna a lista atual de tags conhecidas, ordenada alfabeticamente. */
export function getKnownTags(): string[] {
  return [...read()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/**
 * Adiciona uma tag ao catálogo se ainda não existe (case-insensitive para
 * deduplicação). Retorna a tag normalizada (trim). Tags vazias são ignoradas.
 */
export function addKnownTag(tag: string): string | null {
  const normalized = tag.trim();
  if (!normalized) return null;
  const current = read();
  const exists = current.some((t) => t.toLowerCase() === normalized.toLowerCase());
  if (!exists) {
    write([...current, normalized]);
  }
  return normalized;
}
