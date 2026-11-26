import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Empty",
    tags: ["state", "empty-state", "placeholder", "illustration"],
    description: "Empty state display with icon, title, description, and optional action",
    cssClasses: [".aira-empty", ".aira-empty-compact", ".aira-empty-full-page", ".aira-empty-icon", ".aira-empty-title", ".aira-empty-description"],
    pattern: "function",
    exports: ["Empty"],
    props: [
      { name: "variant", type: '"default" | "compact" | "full-page"', default: '"default"', description: "Layout density of the empty state" },
      { name: "icon", type: "React.ReactNode", description: "Icon element to display" },
      { name: "title", type: "string", description: "Primary heading" },
      { name: "description", type: "string", description: "Supporting text" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Empty\n  icon={<InboxIcon />}\n  title="No results found"\n  description="Try adjusting your search or filters."\n/>\n\n<Empty\n  variant="compact"\n  title="No items"\n  description="Add your first item to get started."\n/>`,
      },
    ],
    accessibility: [
      "Empty é uma região semântica — adicione role='region' aria-label='Estado vazio' quando estiver no body principal.",
      "Title vira heading visual mas não é <h*> automático; passe asChild para promover a heading apropriado da hierarquia.",
      "Ícone em aira-empty-icon é decorativo (size-12 muted) — não precisa alt; texto do title já comunica o estado.",
    ],
    dos: [
      "Use após filtro/busca sem resultados — descreva o que estado significa e ofereça ação corretiva ('limpar filtros').",
      "Use 'compact' em cards/seções pequenas; 'default' em painéis médios; 'full-page' em rotas vazias.",
      "Sempre forneça título E descrição — descrição explica o porquê e o que fazer.",
      "Quando há ação, use Button ou Link logo abaixo da descrição.",
    ],
    donts: [
      "Não use Empty para estados de erro — tem outro semântico (Alert destructive ou ErrorBoundary).",
      "Não escreva 'Sem dados' como título — vago. Use 'Nenhum projeto criado ainda' ou similar específico.",
      "Não esconda ações da CTA dentro de description — coloque Button explícito.",
      "Não use ícone que pareça erro (X, alerta) — Empty é estado neutro, não ruim.",
    ],
};

export default meta;
