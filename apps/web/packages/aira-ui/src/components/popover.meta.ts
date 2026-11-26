import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Popover",
    tags: ["overlay", "popup", "anchor", "floating"],
    description: "Anchored popover panel with configurable alignment and side placement",
    radix: "@radix-ui/react-popover",
    pattern: "forwardRef",
    exports: ["Popover", "PopoverTrigger", "PopoverContent", "PopoverAnchor"],
    props: [
      { name: "align", type: '"start" | "center" | "end"', default: '"center"', description: "Alignment relative to trigger" },
      { name: "side", type: '"top" | "right" | "bottom" | "left"', default: '"bottom"', description: "Preferred side of the trigger" },
      { name: "open / onOpenChange", type: "boolean / fn", description: "Controlled state." },
      { name: "modal", type: "boolean", default: "false", description: "Bloqueia scroll do body quando aberto." },
    ],
    accessibility: [
      "Radix aplica role='dialog' aria-modal=false (popovers são não-modais por padrão).",
      "ESC fecha; clique fora fecha; foco volta ao trigger.",
      "Foco move para dentro do PopoverContent ao abrir (focus trap se modal=true).",
      "Suporta align/side com auto-flip se não couber.",
    ],
    dos: [
      "Use para conteúdo interativo associado a um elemento (mini-form, picker, popover-card).",
      "Para info-only sem interação, use Tooltip (mais leve).",
      "Para modal, use Dialog (semântica de modal real).",
    ],
    donts: [
      "Não anin Popover dentro de Popover — z-index e foco viram caos.",
      "Não force largura > viewport — Popover pode ficar fora da tela.",
      "Não use modal=true sem motivo — usuário espera fechar clicando fora.",
    ],
};

export default meta;
