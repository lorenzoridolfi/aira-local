import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Collapsible",
    tags: ["disclosure", "expand", "collapse", "toggle"],
    description: "Primitive expand/collapse container with trigger and animated content",
    radix: "@radix-ui/react-collapsible",
    pattern: "function",
    exports: ["Collapsible", "CollapsibleTrigger", "CollapsibleContent"],
    props: [
      { name: "open / onOpenChange", type: "boolean / fn", description: "Controlled open state." },
      { name: "defaultOpen", type: "boolean", default: "false", description: "Uncontrolled initial state." },
      { name: "disabled", type: "boolean", default: "false", description: "Desabilita interação." },
    ],
    accessibility: [
      "Radix aplica aria-expanded no trigger e aria-controls apontando para o content.",
      "Enter/Space no trigger expande/colapsa.",
      "CollapsibleTrigger asChild + Button preserva a a11y do botão.",
    ],
    dos: [
      "Use para grupo único de show/hide. Para múltiplos, use Accordion.",
      "Ideal para 'show more' em listas, FAQ inline simples.",
    ],
    donts: [
      "Não anin Collapsible — vire Accordion.",
      "Não esconda conteúdo crítico (CTA primário, info essencial).",
    ],
};

export default meta;
