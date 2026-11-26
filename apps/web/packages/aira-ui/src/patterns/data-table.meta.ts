import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Data Table",
    tags: ["table", "tanstack", "sorting", "filtering", "pagination", "data"],
    description: "Full-featured data table with column sorting, faceted filtering, pagination, and column visibility",
    pattern: "function",
    exports: ["useDataTable", "DataTable", "DataTableColumnHeader", "DataTablePagination", "DataTableViewOptions"],
    props: [
      { name: "columns", type: "ColumnDef<TData>[]", description: "TanStack Table column definitions." },
      { name: "data", type: "TData[]", description: "Array de linhas." },
      { name: "filterColumn", type: "string", description: "Coluna usada para o input de busca global." },
      { name: "facetedFilters", type: "FacetedFilter[]", description: "Array de filtros facetados (status, prioridade...)." },
    ],
    accessibility: [
      "DataTableColumnHeader inclui aria-sort que reflete estado da coluna.",
      "DataTablePagination usa <nav> com aria-label='Pagination'.",
      "Linhas selecionáveis ganham aria-selected='true'.",
      "Para usuários keyboard, navegação por Tab + Enter funciona em todas as colunas/ações.",
    ],
    dos: [
      "Use para listas com sorting/filtering/pagination — substitui Table+lógica manual.",
      "Defina columns com accessorKey + header + cell para cada coluna.",
      "Adicione facetedFilters para colunas categóricas (status, role, prioridade).",
      "Use useDataTable() para acessar API quando precisa de seleção/exportação custom.",
    ],
    donts: [
      "Não use DataTable para listas simples (<20 rows sem ações) — Table direto basta.",
      "Não duplique sorting/filter manuais — use APIs do TanStack Table.",
      "Não force colunas sortáveis sem indicar visualmente (ChevronUp/Down) — feedback obrigatório.",
    ],
};

export default meta;
