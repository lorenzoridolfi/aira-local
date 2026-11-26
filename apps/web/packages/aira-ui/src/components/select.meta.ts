import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Select",
    tags: ["form", "dropdown", "option", "choice"],
    description: "Accessible select with scroll buttons, groups, labels, and separator support",
    cssClasses: [".aira-select-trigger", ".aira-select-content", ".aira-select-item", ".aira-select-separator", ".aira-select-label"],
    radix: "@radix-ui/react-select",
    pattern: "function",
    exports: ["Select", "SelectContent", "SelectGroup", "SelectItem", "SelectLabel", "SelectScrollDownButton", "SelectScrollUpButton", "SelectSeparator", "SelectTrigger", "SelectValue"],
    props: [
      { name: "value", type: "string", description: "Controlled selected value" },
      { name: "onValueChange", type: "(value: string) => void", description: "Selection change callback" },
      { name: "placeholder", type: "string", description: "Placeholder shown when no value selected" },
      { name: "disabled", type: "boolean", default: "false", description: "Disables the select trigger" },
      { name: "size", type: '"xs" | "sm" | "default"', default: '"default"', description: "Altura do gatilho (SelectTrigger): default h-9, sm h-8, xs h-7 na régua do Button xs — para select que vive numa linha de lista ao lado de botões xs." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Select>\n  <SelectTrigger>\n    <SelectValue placeholder="Select an option" />\n  </SelectTrigger>\n  <SelectContent>\n    <SelectGroup>\n      <SelectLabel>Fruits</SelectLabel>\n      <SelectItem value="apple">Apple</SelectItem>\n      <SelectItem value="banana">Banana</SelectItem>\n      <SelectItem value="orange">Orange</SelectItem>\n    </SelectGroup>\n  </SelectContent>\n</Select>`,
      },
    ],
    accessibility: [
      "Radix aplica role='listbox' no content e role='option' nos items; trigger ganha aria-expanded e aria-haspopup.",
      "Setas ↑↓ navegam, Enter/Space seleciona, busca incremental por digitação (typeahead).",
      "Foco volta ao trigger ao fechar; tab fora também fecha.",
      "Para listas longas, SelectScrollUpButton/DownButton aparecem automaticamente.",
      "SelectValue lê o valor selecionado; em form com Label, associe Label htmlFor + Select id.",
    ],
    dos: [
      "Use para 2-15 opções fixas e pré-conhecidas. Acima disso, considere Combobox.",
      "Sempre forneça placeholder no SelectValue até existir seleção.",
      "Agrupe com SelectGroup + SelectLabel quando há categorias claras.",
      "Para form integrado, combine com Field pattern (label + error + description).",
    ],
    donts: [
      "Não use Select para opções <3 — Radio Group ou Toggle Group são mais visíveis.",
      "Não use sem Label associada — placeholder não substitui label.",
      "Não force className no SelectContent quebrando z-index do Radix Portal — vai colidir com Dialog/Sheet abertos.",
      "Não permita seleção 'vazia' via SelectItem sem value — Radix exige value único; representado por null/undefined no estado externo.",
    ],
};

export default meta;
