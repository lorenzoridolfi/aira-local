import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Pagination",
    tags: ["navigation", "pages", "list", "data"],
    description: "Page navigation with numbered links, previous/next, and ellipsis for large ranges",
    pattern: "function",
    exports: ["Pagination", "PaginationContent", "PaginationLink", "PaginationItem", "PaginationPrevious", "PaginationNext", "PaginationEllipsis"],
    props: [
      { name: "isActive (PaginationLink)", type: "boolean", default: "false", description: "Marca página atual; aplica aria-current='page'." },
      { name: "size (PaginationLink)", type: '"icon" | "default"', description: "Tamanho do link de página." },
      { name: "href / asChild", type: "string / boolean", description: "Renderiza como <a> ou via Slot (use com Link de roteador)." },
    ],
    accessibility: [
      "Pagination renderiza <nav aria-label='pagination'> automaticamente.",
      "PaginationLink isActive aplica aria-current='page' — leitor anuncia 'current page'.",
      "PaginationPrevious/Next têm aria-label automático ('Go to previous page').",
      "PaginationEllipsis renderiza com aria-hidden + sr-only fallback ('More pages').",
    ],
    dos: [
      "Use em listas paginadas com >20 items.",
      "Mostre primeira/última + ±2 ao redor da current; restante com Ellipsis.",
      "asChild + <Link> para SPA, href= para nav real.",
    ],
    donts: [
      "Não esconda PaginationPrevious/Next nos extremos — desabilite (disabled) em vez disso.",
      "Não use Pagination para infinite scroll — semântica diferente.",
      "Não force tamanho icon em mobile sem aria-label adequado.",
    ],
};

export default meta;
