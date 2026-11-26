import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Shine Border",
    tags: ["decorative", "animation", "border", "effect", "card"],
    description: "Decorative animated border effect that cycles a gradient shine around a container",
    pattern: "function",
    exports: ["ShineBorder"],
    props: [
      { name: "className", type: "string", description: "Forwarded para wrapper; defina rounded-* e padding aqui." },
      { name: "duration", type: "string", default: '"14s"', description: "Duração do ciclo do brilho via CSS variable --duration." },
      { name: "color (custom CSS)", type: "string", description: "Override do gradient via CSS var --color (default usa primary)." },
    ],
    accessibility: [
      "Decorativo — não impõe role/ARIA. O conteúdo dentro carrega a a11y.",
      "@media (prefers-reduced-motion: reduce) deve desabilitar a animação (regra global do preset cuida).",
      "Não use ShineBorder em elementos críticos para foco — distrai keyboard users.",
    ],
    dos: [
      "Use em CTAs especiais (PRO, NEW), banners de upgrade, hero highlights.",
      "Combine com bg-card + rounded-xl para frame card padrão.",
      "Use overflow-hidden no wrapper pai pra evitar que o gradient atravesse a borda do container.",
    ],
    donts: [
      "Não aplique ShineBorder em múltiplos elementos da mesma tela — fica ruidoso.",
      "Não use em elementos que precisam border-color tokenizado — ShineBorder usa gradient.",
      "Não combine com box-shadow forte — competem visualmente.",
    ],
};

export default meta;
