import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Spinner",
    tags: ["loading", "feedback", "indicator"],
    description: "Animated loading spinner in three sizes for inline loading states",
    cssClasses: [".aira-spinner", ".aira-spinner-sm", ".aira-spinner-md", ".aira-spinner-lg"],
    pattern: "function",
    exports: ["Spinner"],
    props: [
      { name: "size", type: '"sm" | "md" | "lg"', default: '"md"', description: "Size of the spinner" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Spinner size="sm" />\n<Spinner size="md" />\n<Spinner size="lg" />`,
      },
    ],
    accessibility: [
      "Spinner sozinho é decorativo — sempre envolva em container com role='status' aria-live='polite' aria-label='Carregando…' para anunciar.",
      "@media (prefers-reduced-motion: reduce) reduz a rotação automaticamente (regra global do preset).",
      "Para inline em botão (Button isLoading), o próprio Button já adiciona aria-busy — não envolva de novo.",
    ],
    dos: [
      "Use 'sm' inline em botões/badges; 'md' em cards/sections; 'lg' em telas inteiras.",
      "Combine com texto ('Carregando…') quando a operação demora >2s — feedback explícito reduz ansiedade.",
      "Para loadings curtos (<300ms), prefira não mostrar spinner — flash visual gera mais distração que ajuda.",
    ],
    donts: [
      "Não anime cor (rainbow spinner) — ruído visual sem ganho semântico.",
      "Não use Spinner sem container aria — leitor não sabe que algo está acontecendo.",
      "Não substitua Skeleton por múltiplos Spinners — Skeleton imita layout final, Spinner é abstrato.",
    ],
};

export default meta;
