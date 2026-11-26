import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Combobox",
    tags: ["select", "search", "autocomplete", "command", "popover"],
    description: "Searchable select — composes Command + Popover + Button",
    pattern: "function",
    exports: ["Combobox"],
    props: [
      { name: "options", type: "ComboboxOption[]", description: "Array of { value, label } options" },
      { name: "value", type: "string", description: "Currently selected value" },
      { name: "onSelect", type: "(value: string) => void", description: "Selection callback" },
      { name: "placeholder", type: "string", default: '"Select..."', description: "Placeholder text" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Combobox\n  options={[\n    { value: "react", label: "React" },\n    { value: "vue", label: "Vue" },\n  ]}\n  value={value}\n  onSelect={setValue}\n  placeholder="Select framework..."\n/>`,
      },
    ],
    accessibility: [
      "Composição Command + Popover — Radix aplica role='combobox' no trigger e role='listbox' no popover.",
      "Setas ↑↓ navegam, Enter seleciona, ESC fecha; busca incremental por digitação.",
      "aria-expanded e aria-controls atualizam automaticamente.",
      "Para listas longas (>50 opções), virtualize manualmente — Command não tem virtualização built-in.",
    ],
    dos: [
      "Use quando há muitas opções e busca por digitação ajuda (frameworks, países, usuários).",
      "Sempre forneça label associada (via Field) ou aria-label no trigger.",
      "Para opções <8 e fixas, prefira Select — menos peso e mesma a11y.",
    ],
    donts: [
      "Não use Combobox para multi-select (escolher múltiplos valores) — quebra modelo. Use MultiSelect ou TagInput.",
      "Não bloqueie criação livre — se usuário precisa adicionar opção nova, considere CreatableCombobox custom.",
      "Não use sem placeholder — sem ele, estado vazio fica ambíguo.",
    ],
};

export default meta;
