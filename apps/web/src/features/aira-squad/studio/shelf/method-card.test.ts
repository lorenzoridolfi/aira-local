/**
 * `cardParaBaixar` — o `.md` que "Baixar" entrega.
 *
 * O que se afirma: o frontmatter é o do corpus (`library/knowledge/methods/<slug>.md`) e
 * sobrevive a prosa com dois-pontos e aspas; o corpo é o da ficha, ou o `# Nome` + resumo
 * quando a ficha não tem corpo.
 */

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

import type { MetodoFicha } from "../lib/methods-api";
import { cardParaBaixar } from "./method-card";

function ficha(parcial: Partial<MetodoFicha> = {}): MetodoFicha {
  return {
    slug: "affinity-diagram",
    name: "Affinity Diagram",
    kind: "technique",
    description: "Organiza itens por afinidade.",
    sources: ["MJV Press. Design Thinking: Business Innovation."],
    modes: ["synthesis", "convergence"],
    visual_artifact_path: "library/visual-artifacts/affinity-diagram.html",
    version: 1,
    status: "published",
    updated_at: "2026-10-01T10:00:00",
    published_at: "2026-10-01T10:00:00",
    size: 10,
    shared: true,
    body: "# Affinity Diagram\n\n## O que é\nClustering.",
    ...parcial,
  };
}

/** O card de volta em frontmatter + corpo, como `split_frontmatter` o leria. */
function separa(card: string): { fm: Record<string, unknown>; corpo: string } {
  const m = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(card);
  if (!m) throw new Error(`não é um card: ${card}`);
  return { fm: parseYaml(m[1]), corpo: m[2] };
}

describe("cardParaBaixar", () => {
  it("frontmatter do corpus, na ordem dele, e o corpo da ficha", () => {
    const card = cardParaBaixar(ficha());
    const { fm, corpo } = separa(card);

    expect(Object.keys(fm)).toEqual([
      "name", "type", "kind", "description", "sources", "visual-artifact", "modes",
    ]);
    expect(fm).toMatchObject({
      name: "affinity-diagram",
      type: "knowledge",
      kind: "technique",
      sources: ["MJV Press. Design Thinking: Business Innovation."],
      "visual-artifact": "library/visual-artifacts/affinity-diagram.html",
      modes: ["synthesis", "convergence"],
    });
    expect(corpo).toBe("# Affinity Diagram\n\n## O que é\nClustering.\n");
  });

  it("descrição com dois-pontos e aspas continua YAML válido", () => {
    const description = 'Pergunta: "e se?" — sem: quebrar';
    expect(separa(cardParaBaixar(ficha({ description }))).fm.description).toBe(description);
  });

  it("sem artefato visual, a chave não aparece", () => {
    const { fm } = separa(cardParaBaixar(ficha({ visual_artifact_path: null })));
    expect("visual-artifact" in fm).toBe(false);
  });

  it("sem corpo, cai no nome + resumo", () => {
    const { corpo } = separa(cardParaBaixar(ficha({ body: null })));
    expect(corpo).toBe("# Affinity Diagram\n\nOrganiza itens por afinidade.\n");
  });
});
