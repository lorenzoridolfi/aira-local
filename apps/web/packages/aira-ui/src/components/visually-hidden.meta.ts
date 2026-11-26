import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Visually Hidden",
    tags: ["accessibility", "a11y", "screen-reader", "hidden"],
    description: "Visually hides content while keeping it accessible to screen readers",
    radix: "@radix-ui/react-visually-hidden",
    pattern: "const",
    exports: ["VisuallyHidden"],
    props: [
      { name: "asChild", type: "boolean", default: "false", description: "Renderiza como filho via Slot — preserva semântica do filho." },
      { name: "children", type: "ReactNode", description: "Conteúdo lido pelo screen reader mas oculto visualmente." },
    ],
    accessibility: [
      "Usa CSS clip + position absolute + 1px size — invisível mas presente no AOM (accessibility tree).",
      "Foco e seleção do texto ainda funcionam (não usa display:none).",
      "Use para labels redundantes em buttons icon-only quando aria-label não é suficiente (ex: dialog title obrigatório).",
    ],
    dos: [
      "Use para DialogTitle/SheetTitle quando o título é apenas decorativo (não pode ser visível).",
      "Use para texto de contexto em buttons icon-only (junto com aria-label).",
      "Use em CommandDialog headers obrigatórios pelo Radix.",
    ],
    donts: [
      "Não use VisuallyHidden para esconder conteúdo de TODOS — use display:none ou hidden.",
      "Não substitua aria-label por VisuallyHidden em <button> — aria-label é mais leve.",
      "Não esconda CTAs primárias em VisuallyHidden — afeta UX visual.",
    ],
};

export default meta;
