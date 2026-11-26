import type { Workspace } from "./types";

/** IDs dos espaços seed MJV — devem sempre aparecer primeiro em listas. */
export const MJV_SEED_IDS = new Set<string>([
  "mjv-jornada-cx",
  "mjv-colab",
  "radar-aira-insights",
]);

export function isMjvWorkspace(ws: Pick<Workspace, "id">): boolean {
  return MJV_SEED_IDS.has(ws.id);
}

/** Ordena MJV seeds primeiro, preservando a ordem relativa original. */
export function sortMjvFirst<T extends Pick<Workspace, "id">>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const am = isMjvWorkspace(a) ? 0 : 1;
    const bm = isMjvWorkspace(b) ? 0 : 1;
    return am - bm;
  });
}
