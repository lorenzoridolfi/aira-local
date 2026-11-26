import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Sheet",
    tags: ["overlay", "panel", "slide", "side", "drawer"],
    description: "Side sheet that slides in from any edge — top, right, bottom, or left",
    radix: "@radix-ui/react-dialog",
    pattern: "forwardRef",
    exports: ["Sheet", "SheetTrigger", "SheetClose", "SheetContent", "SheetHeader", "SheetFooter", "SheetTitle", "SheetDescription"],
    props: [
      { name: "side", type: '"top" | "right" | "bottom" | "left"', default: '"right"', description: "Edge from which the sheet slides in" },
      { name: "open / onOpenChange", type: "boolean / fn", description: "Controlled state." },
      { name: "container", type: "HTMLElement | null", description: "Nó onde o portal monta. Sem ele o sheet é da janela; com um nó posicionado + className='absolute', ele fica confinado àquela região." },
      { name: "overlayClassName", type: "string", description: "Classes do véu. É o único jeito de reposicionar ou re-empilhar o overlay, que é renderizado por dentro do SheetContent." },
      { name: "staticOverlay", type: "boolean", default: "false", description: "Véu para modal={false}: o overlay do Radix só renderiza em modo modal, então sem isto um sheet não-modal fica sem véu." },
    ],
    accessibility: [
      "Sheet usa primitivos Dialog do Radix — role='dialog' aria-modal='true' + focus trap.",
      "SheetTitle e SheetDescription são REQUIRED.",
      "ESC fecha; clique no overlay fecha; foco volta ao trigger.",
      "Bloqueia scroll do body enquanto aberto.",
      "⚠ Com modal={false} o Radix NÃO prende o foco, não trava o scroll e não põe aria-hidden no resto — Tab sai do painel. ESC, foco de entrada e retorno ao trigger continuam. Use só quando o resto da tela precisa seguir alcançável.",
    ],
    dos: [
      "Use para flows mais longos que Dialog (multi-step form, settings, filtros).",
      "side='right' (default) é convencional para painéis auxiliares; 'left' para nav drawer.",
      "Combine com SheetClose asChild + Button variant='outline' para Cancel.",
      "Para confinar o sheet a uma região (e deixar um header fora do véu): container={nó} + className='absolute' + modal={false} + staticOverlay.",
    ],
    donts: [
      "Não use Sheet em mobile sem testar — Drawer (vaul) é melhor para bottom-sheet.",
      "Não anin Sheet dentro de Dialog ou outro Sheet.",
      "Não force largura > 600px — Sheet larger que isso vira 'mini-page', use rota.",
    ],
};

export default meta;
