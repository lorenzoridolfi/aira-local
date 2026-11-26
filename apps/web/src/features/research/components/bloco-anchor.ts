import { trimHyphens } from "@/lib/slugify";

/** Gera id de âncora estável para um bloco da síntese a partir do título. */
export function blocoAnchorId(titulo: string): string {
  const slug = trimHyphens(
    titulo
      .toLowerCase()
      .normalize("NFD")
      .replaceAll(/\p{Diacritic}/gu, "")
      .replaceAll(/[^a-z0-9]+/g, "-"),
  );
  return `bloco-${slug || "item"}`;
}
