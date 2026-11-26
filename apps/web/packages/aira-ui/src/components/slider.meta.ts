import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Slider",
    tags: ["form", "range", "input", "number"],
    description: "Range slider for selecting a numeric value or range with ARIA support",
    radix: "@radix-ui/react-slider",
    pattern: "function",
    exports: ["Slider"],
    props: [
      { name: "value", type: "number[]", description: "Controlled value(s) — use two values for range" },
      { name: "onValueChange", type: "(value: number[]) => void", description: "Change callback" },
      { name: "min", type: "number", default: "0", description: "Minimum value" },
      { name: "max", type: "number", default: "100", description: "Maximum value" },
      { name: "step", type: "number", default: "1", description: "Increment step" },
      { name: "orientation", type: '"horizontal" | "vertical"', default: '"horizontal"', description: "Direção do slider." },
      { name: "disabled", type: "boolean", default: "false", description: "Desabilita interação." },
    ],
    accessibility: [
      "Radix aplica role='slider' + aria-valuemin/max/now em cada thumb.",
      "Setas ←→ ajustam valor; PageUp/PageDown saltam 10x; Home/End vão para min/max.",
      "Forneça aria-label descritivo no Slider quando não há label visível adjacente.",
      "Para range (2 thumbs), cada thumb tem seu próprio aria-label opcional.",
    ],
    dos: [
      "Use para inputs numéricos contínuos (volume, brightness, range de filtros).",
      "Para single value, passe um array com 1 número; para range, passe array com 2 números (min, max).",
      "Combine com texto exibindo valor atual — feedback claro pro usuário.",
      "Use step proporcional ao max (ex: max=100 step=5, max=1 step=0.05) — passos muito finos sem campo numérico associado ficam difíceis.",
    ],
    donts: [
      "Não use Slider para escolha discreta de poucos valores (3-5) — Radio/Toggle são mais claros.",
      "Não esconda min/max labels — usuário precisa contexto para o range.",
      "Não use step muito pequeno (0.001) sem campo numérico associado — fineGrain confuso.",
    ],
};

export default meta;
