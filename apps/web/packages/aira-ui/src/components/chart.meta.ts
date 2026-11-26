import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Chart",
    tags: ["data", "visualization", "recharts", "graph", "analytics"],
    description: "Recharts wrapper with unified theme tokens, accessible tooltips, and legend",
    pattern: "function",
    exports: ["ChartContainer", "ChartTooltip", "ChartTooltipContent", "ChartLegend", "ChartLegendContent", "ChartStyle"],
    props: [
      { name: "config", type: "ChartConfig", description: "Key-to-label/color mapping for chart series. Cores devem usar tokens DS (ex: 'var(--chart-1)')." },
      { name: "children", type: "ReactNode", description: "Recharts components (BarChart, LineChart, AreaChart, etc.) com seus elementos filhos." },
      { name: "id", type: "string", description: "ID único para o ChartStyle injetado." },
    ],
    accessibility: [
      "Charts visuais NÃO são acessíveis por padrão — sempre forneça alternativa textual (Table com mesmos dados, ou aria-describedby apontando para resumo).",
      "ChartTooltipContent tem boa a11y de hover, mas usuários keyboard-only não recebem tooltip. Considere expor data via Table dual.",
      "Use config com labels descritivos — esses aparecem em tooltips e legend.",
      "Evite cores como único diferenciador entre séries — use também patterns/dashes.",
      "Para charts com >5 séries, considere paginação ou drill-down em vez de empilhar.",
    ],
    dos: [
      "Use --chart-1 a --chart-5 do DS — paleta otimizada para distinção em ambos os temas.",
      "Combine com ChartLegend para identificação visual das séries.",
      "Para BarChart, ordene categorias por valor (descending) — facilita scan.",
      "Sempre forneça Table com os mesmos dados para a11y completa.",
    ],
    donts: [
      "Não invente cores fora dos --chart-* tokens — quebra harmonia em dark mode.",
      "Não use 3D charts — distorce percepção e prejudica a11y.",
      "Não use pie chart com >5 fatias — vire bar chart.",
      "Não confie só em tooltip para revelar dados — keyboard users perdem.",
    ],
};

export default meta;
