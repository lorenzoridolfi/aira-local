import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Multi Select",
    tags: ["select", "multi-value", "badge", "search", "command", "filter"],
    description: "Multi-value searchable dropdown with badge pills — composes Command + Popover + Badge",
    pattern: "function",
    exports: ["MultiSelect"],
    props: [
      { name: "options", type: "{ label: string; value: string }[]", description: "Available options to select from" },
      { name: "value", type: "string[]", description: "Controlled array of selected values" },
      { name: "onChange", type: "(values: string[]) => void", description: "Selection change callback" },
      { name: "placeholder", type: "string", default: '"Select options..."', description: "Trigger placeholder text" },
      { name: "maxSelected", type: "number", description: "Limite de seleções; bloqueia novas após atingir." },
    ],
    accessibility: [
      "Combina Popover + Command — herda a11y de ambos (combobox + listbox + checkbox-like items).",
      "Setas ↑↓ navegam, Enter alterna seleção (toggle), ESC fecha.",
      "Items selecionados aparecem como Badge dentro do trigger; cada Badge é removível com X.",
      "aria-label do trigger inclui contagem ('3 selected').",
    ],
    dos: [
      "Use para tags, categorias, filtros multi-valor com busca.",
      "Para opções <8, considere FacetedFilter (mais leve).",
      "Para criação de novos valores (free-text), use TagInput.",
      "Defina maxSelected onde excesso causa problema (form com limite).",
    ],
    donts: [
      "Não use MultiSelect para single value — use Combobox.",
      "Não esconda os Badges das seleções — feedback crítico.",
      "Não force largura fixa do trigger — Badges precisam de espaço para crescer.",
    ],
};

export default meta;
