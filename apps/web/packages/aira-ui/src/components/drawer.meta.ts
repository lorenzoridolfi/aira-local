import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Drawer",
    tags: ["overlay", "panel", "slide", "mobile", "sheet"],
    description: "Vaul-powered bottom drawer with drag-to-dismiss and snap points",
    pattern: "function",
    exports: ["Drawer", "DrawerPortal", "DrawerOverlay", "DrawerTrigger", "DrawerClose", "DrawerContent", "DrawerHeader", "DrawerFooter", "DrawerTitle", "DrawerDescription"],
    props: [
      { name: "open / onOpenChange", type: "boolean / fn", description: "Controlled state." },
      { name: "shouldScaleBackground", type: "boolean", default: "false", description: "Vaul shrinks o body atrás (efeito iOS-like) — exige html.bg classe específica." },
      { name: "snapPoints", type: "(string | number)[]", description: "Pontos de parada (ex: ['148px', 0.5, 1])." },
      { name: "dismissible", type: "boolean", default: "true", description: "Permite fechar via swipe down / clique no overlay." },
    ],
    accessibility: [
      "Vaul fornece role='dialog' aria-modal='true' + focus trap.",
      "DrawerTitle e DrawerDescription são REQUIRED — Radix loga warning se ausentes.",
      "Swipe down fecha (mobile); ESC fecha (desktop); clique no overlay fecha.",
      "Foco volta ao trigger; tab não escapa do drawer.",
    ],
    dos: [
      "Use para Sheet de mobile — mais natural que Dialog em telas pequenas.",
      "Combine com snapPoints para drawer expansível por etapas (peek/half/full).",
      "Use DrawerClose asChild + Button variant='outline' para Cancel.",
    ],
    donts: [
      "Não use Drawer em desktop — Dialog ou Sheet são melhores.",
      "Não set dismissible=false sem motivo forte (segurança) — usuário espera dispensar.",
      "Não aninhe Drawer dentro de Drawer.",
    ],
};

export default meta;
