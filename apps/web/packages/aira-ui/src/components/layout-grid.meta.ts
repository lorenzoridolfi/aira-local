import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Layout Grid",
  tags: ["layout", "grid", "responsive"],
  description:
    "Primitivo de layout CSS Grid responsivo (1 col mobile, N em sm+, opcional N em lg+). Aceita qualquer conteúdo. Use sempre que precisar de grade homogênea de cards/items.",
  pattern: "function",
  exports: ["LayoutGrid"],
  props: [
    {
      name: "cols",
      type: "1 | 2 | 3 | 4 | 5 | 6",
      description: "Colunas em sm+ (≥640px). Mobile sempre 1. Default 4.",
    },
    {
      name: "lgCols",
      type: "1 | 2 | 3 | 4 | 5 | 6",
      description:
        "Override em lg+ (≥1024px). Opcional. Use quando o número de colunas em telas grandes for diferente do sm. Ex: cols=2 lgCols=4 dá 1 → 2 → 4.",
    },
    {
      name: "gap",
      type: '"xs" | "sm" | "md" | "lg"',
      description: "Spacing entre células (gap-1/2/3/4). Default sm.",
    },
    {
      name: "as",
      type: '"div" | "ul" | "ol" | "section"',
      description: "Tag HTML do container. Default div.",
    },
  ],
  examples: [
    {
      tab: "Básico (1 → 4)",
      code: `<LayoutGrid cols={4} gap="sm">
  {items.map(i => <Card key={i.id}>{i.label}</Card>)}
</LayoutGrid>`,
    },
    {
      tab: "Breakpoint intermediário (1 → 2 → 4)",
      code: `<LayoutGrid cols={2} lgCols={4} gap="md">
  {kpis.map(k => <MetricCard key={k.id} {...k} />)}
</LayoutGrid>`,
    },
    {
      tab: "Lista semântica",
      code: `<LayoutGrid cols={3} gap="md" as="ul">
  {workspaces.map(w => (
    <li key={w.id}><WorkspaceCard {...w} /></li>
  ))}
</LayoutGrid>`,
    },
  ],
  accessibility: [
    "Use as='ul' (ou as='ol') quando o conteúdo é uma lista semântica — leitores anunciam contagem e navegação por item.",
    "Quando renderizar como <section>, forneça aria-label ou aria-labelledby pra dar nome ao landmark.",
    "Grid é puramente visual — não altera ordem de leitura do DOM, então mantenha a ordem dos children consistente com a hierarquia esperada pelo screen reader.",
  ],
  dos: [
    "Use cols sozinho pra 2 breakpoints (mobile / sm+).",
    "Use cols + lgCols quando precisar de degradação progressiva (tablet ≠ desktop).",
    "Use as='ul' quando o conteúdo é lista semântica (a11y).",
  ],
  donts: [
    "Não recrie o grid com classes Tailwind à mão pra fugir do limite de cols — abra issue pra estender o componente.",
    "Não passe colunas dinâmicas via cols (precisa ser literal do enum pra Tailwind capturar).",
    "Não use pra layouts complexos com cell spans — use grid manual.",
  ],
};

export default meta;
