import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Hover Card",
    tags: ["overlay", "preview", "hover", "popup", "tooltip"],
    description: "Rich hover card popup for showing preview content on link or trigger hover",
    radix: "@radix-ui/react-hover-card",
    pattern: "function",
    exports: ["HoverCard", "HoverCardTrigger", "HoverCardContent"],
    props: [
      { name: "openDelay", type: "number", default: "700", description: "Delay (ms) antes de abrir no hover." },
      { name: "closeDelay", type: "number", default: "300", description: "Delay (ms) antes de fechar." },
      { name: "side / align (Content)", type: "string", description: "Posicionamento relativo ao trigger." },
    ],
    accessibility: [
      "Hover-only por design — keyboard users não acessam (use Popover se a info é crítica).",
      "Foco no trigger TAMBÉM abre (suporta keyboard).",
      "ESC fecha quando aberto via foco.",
    ],
    dos: [
      "Use para preview rico de @user, link, recurso (info supplementary).",
      "Combine com asChild + <Link> — preserva navegação.",
      "Mantenha conteúdo curto; HoverCard não suporta interação dentro (use Popover).",
    ],
    donts: [
      "Não use para info crítica — keyboard-only users perdem (sem foco).",
      "Não combine com onClick que navega — espera-se que abra ao hover, não navegue.",
      "Não esconda CTA primário em HoverCard.",
    ],
};

export default meta;
