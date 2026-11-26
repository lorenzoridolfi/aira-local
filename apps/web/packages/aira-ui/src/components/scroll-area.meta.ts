import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Scroll Area",
    tags: ["layout", "overflow", "scroll", "custom-scrollbar"],
    description: "Custom-styled scrollable area with themed scrollbar across browsers",
    radix: "@radix-ui/react-scroll-area",
    pattern: "forwardRef",
    exports: ["ScrollArea", "ScrollBar"],
    props: [
      { name: "type", type: '"auto" | "always" | "scroll" | "hover"', default: '"hover"', description: "Quando o scrollbar aparece." },
      { name: "scrollHideDelay", type: "number", default: "600", description: "Delay (ms) antes de esconder em hover/scroll." },
      { name: "orientation (ScrollBar)", type: '"vertical" | "horizontal"', default: '"vertical"', description: "Direção do bar." },
    ],
    accessibility: [
      "Suporta scroll por teclado nativo (PageUp/Down, Home/End).",
      "Scroll também via touch/wheel sem perder foco.",
      "Para listas longas, considere virtualização externa (TanStack Virtual) — ScrollArea não virtualiza.",
    ],
    dos: [
      "Use quando o scroll customizado é desejado (sidebar, panel, dropdown longo).",
      "Combine com altura fixa (h-N) — sem altura, ScrollArea não scrolla.",
      "Use type='always' em painéis onde scrollbar serve como indicador de mais conteúdo.",
    ],
    donts: [
      "Não use ScrollArea no body inteiro — quebra UX nativa do browser.",
      "Não esconda scrollbar 100% (type=auto sem altura) — usuário não sabe que tem mais.",
      "Não aplique padding diretamente no ScrollArea — use no filho interno.",
    ],
};

export default meta;
