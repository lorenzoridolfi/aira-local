import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Toggle Group",
    tags: ["form", "selection", "group", "toggle", "toolbar"],
    description: "Group of toggle buttons with single or multiple selection modes",
    radix: "@radix-ui/react-toggle-group",
    pattern: "function",
    exports: ["ToggleGroup", "ToggleGroupItem"],
    props: [
      { name: "type", type: '"single" | "multiple"', description: "Selection mode — one or many items" },
      { name: "value", type: "string | string[]", description: "Controlled selected value(s)" },
      { name: "onValueChange", type: "fn", description: "Callback de mudança." },
      { name: "variant (Item)", type: '"default" | "outline"', description: "Visual style." },
      { name: "size (Item)", type: '"sm" | "default" | "lg"', default: '"default"', description: "Tamanho." },
    ],
    accessibility: [
      "type='single' aplica role='radiogroup' + role='radio'; type='multiple' aplica role='group' + aria-pressed em items.",
      "Setas ←→ navegam entre items; Tab leva foco para fora.",
      "Items unpressed em single mode permanecem focáveis (radio behavior).",
      "Sempre forneça aria-label nos items icon-only.",
    ],
    dos: [
      "type='single' para escolha exclusiva (alignment: left/center/right).",
      "type='multiple' para formatting toggle (bold + italic + underline).",
      "Em filter bars, type='multiple' é mais comum.",
    ],
    donts: [
      "Não combine type single+multiple no mesmo ToggleGroup (não suportado).",
      "Não force largura igual em items com label desigual sem flex-1.",
      "Não use ToggleGroup type='single' onde Tabs faria mais sentido (tab content panes).",
    ],
};

export default meta;
