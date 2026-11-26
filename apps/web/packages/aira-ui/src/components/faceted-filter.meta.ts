import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Faceted Filter",
    tags: ["filter", "search", "popover", "badge", "command", "multi-select"],
    description: "Composite filter using Popover + Command + Badge for multi-value faceted filtering",
    pattern: "function",
    exports: ["FacetedFilter"],
    props: [
      { name: "title", type: "string", description: "Label shown on the trigger button" },
      { name: "options", type: "{ label: string; value: string; icon?: React.ReactNode }[]", description: "Available filter options" },
      { name: "selectedValues", type: "Set<string>", description: "Currently selected values" },
      { name: "onSelectionChange", type: "(values: Set<string>) => void", description: "Callback ao mudar seleção." },
    ],
    accessibility: [
      "Composição Popover + Command — herda a11y de ambos (combobox + listbox).",
      "Setas ↑↓ navegam, Enter alterna seleção, ESC fecha.",
      "Badges das seleções aparecem no trigger; aria-label inclui contagem.",
      "Botão 'Clear all' reseta seleção quando há ≥3 selecionados.",
    ],
    dos: [
      "Use em data tables/listas com colunas categóricas (status, prioridade, owner).",
      "Combine múltiplos FacetedFilter para filtragem composta AND.",
      "Mantenha options ≤20; acima disso, use Combobox com search.",
    ],
    donts: [
      "Não use para single-select (use Select).",
      "Não esconda o badge de contagem quando há seleções ativas — feedback crucial.",
      "Não force largura fixa — o trigger expande conforme seleções aparecem nele.",
    ],
};

export default meta;
