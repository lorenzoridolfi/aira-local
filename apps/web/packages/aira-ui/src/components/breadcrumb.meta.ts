import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Breadcrumb",
    tags: ["navigation", "wayfinding", "hierarchy", "trail"],
    description: "Navigation breadcrumb trail with ellipsis support for deep hierarchies",
    radix: "@radix-ui/react-slot",
    pattern: "function",
    exports: ["Breadcrumb", "BreadcrumbList", "BreadcrumbItem", "BreadcrumbLink", "BreadcrumbPage", "BreadcrumbSeparator", "BreadcrumbEllipsis"],
    props: [
      { name: "className (cada slot)", type: "string", description: "Forwarded para o elemento renderizado (nav/ol/li/a)." },
      { name: "asChild (BreadcrumbLink)", type: "boolean", default: "false", description: "Renderiza como filho via Radix Slot — use para integrar com <Link> de roteador." },
      { name: "separator (BreadcrumbSeparator)", type: "ReactNode", description: "Custom separator (default = ChevronRight)." },
    ],
    accessibility: [
      "Breadcrumb root renderiza <nav aria-label='breadcrumb'> automaticamente.",
      "BreadcrumbList renderiza <ol> — semântico para sequência ordenada.",
      "BreadcrumbPage marca a página atual com aria-current='page' (não é link).",
      "BreadcrumbSeparator usa role='presentation' — leitor pula (não anuncia '>').",
      "BreadcrumbEllipsis recebe aria-label='More' implicitamente.",
    ],
    dos: [
      "Use para navegação hierárquica em apps com profundidade ≥3 níveis.",
      "Combine BreadcrumbLink + asChild com <Link> do React Router para SPA.",
      "Use BreadcrumbEllipsis em mobile para esconder níveis intermediários.",
      "Última item DEVE ser BreadcrumbPage (página atual) — não link.",
    ],
    donts: [
      "Não use Breadcrumb em apps single-page sem hierarquia — vazio.",
      "Não substitua separator por texto longo — quebra leitura visual.",
      "Não tornar BreadcrumbPage clicável — convenção é não-link.",
      "Não use Breadcrumb em mobile-first design sem responsividade — ocupa muita largura.",
    ],
};

export default meta;
