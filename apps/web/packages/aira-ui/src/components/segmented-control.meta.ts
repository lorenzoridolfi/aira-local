import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Segmented Control",
    tags: ["navigation", "selection", "toggle", "animated", "pill"],
    description: "Animated pill selector with motion-powered sliding indicator for mutually exclusive choices",
    pattern: "function",
    exports: ["SegmentedControl"],
    props: [
      { name: "options", type: "{ label: string; value: string }[]", description: "Available segments" },
      { name: "value", type: "string", description: "Currently selected segment value" },
      { name: "onChange", type: "(value: string) => void", description: "Selection change callback" },
      { name: "size", type: '"sm" | "md"', default: '"md"', description: "Tamanho dos segments." },
    ],
    accessibility: [
      "Renderiza role='radiogroup' + role='radio' por segment + aria-checked.",
      "Setas ←→ navegam; Tab leva foco para fora do grupo.",
      "Indicador animado é decorativo (aria-hidden).",
    ],
    dos: [
      "Use para 2-4 opções mutually exclusive curtas (Day/Week/Month, View modes).",
      "Mantenha labels curtos (1-2 palavras) — a animação fica esquisita com texto longo.",
      "Para 5+ opções, use Select ou ToggleGroup vertical.",
    ],
    donts: [
      "Não use SegmentedControl para múltipla seleção — ele é exclusivo por design.",
      "Não esconda labels — apenas ícone funciona mal sem aria-label individual.",
      "Não force largura igual em segments com label muito desigual — quebra a animação.",
    ],
};

export default meta;
