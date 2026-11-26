import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Heading",
    tags: ["typography", "title", "cva", "display", "h1", "h2", "h3"],
    description: "Semantic heading with CVA variants for h1–h4 levels and font weight control",
    pattern: "forwardRef",
    exports: ["Heading", "headingVariants"],
    props: [
      { name: "variant", type: '"h1" | "h2" | "h3" | "h4"', default: '"h2"', description: "Semantic heading level and visual size" },
      { name: "weight", type: '"semibold" | "medium" | "regular"', default: '"semibold"', description: "Font weight" },
      { name: "asChild", type: "boolean", default: "false", description: "Renders as child element via Radix Slot" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Heading variant="h1">Heading 1</Heading>\n<Heading variant="h2">Heading 2</Heading>\n<Heading variant="h3">Heading 3</Heading>\n<Heading variant="h4">Heading 4</Heading>`,
      },
      {
        tab: "Weights",
        code: `<Heading variant="h2" weight="semibold">Semibold</Heading>\n<Heading variant="h2" weight="medium">Medium</Heading>\n<Heading variant="h2" weight="regular">Regular</Heading>`,
      },
    ],
    accessibility: [
      "variant define o elemento HTML (h1/h2/h3/h4) — sempre semântico.",
      "asChild + outro componente preserva o nível semântico.",
      "Use APENAS um h1 por página/rota.",
    ],
    dos: [
      "Use Heading em vez de <h*> direto para garantir consistência de fontes/sizes.",
      "Mantenha hierarquia: h1 → h2 → h3, sem pular níveis.",
      "Use `as` para divergir do variant quando precisar do tamanho visual sem alterar o nível semântico (ex: variant='h3' as='h2').",
    ],
    donts: [
      "Não use Heading variant para tamanho visual sem motivo semântico — escolha o nível pela hierarquia.",
      "Não force fontFamily inline — DM Sans para h1-h3, Inter para h4 já é automático.",
    ],
};

export default meta;
