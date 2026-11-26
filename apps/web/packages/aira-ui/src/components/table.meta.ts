import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Table",
    tags: ["data", "grid", "rows", "columns", "layout"],
    description: "Accessible HTML table with header, body, footer, caption, and cell slots",
    cssClasses: [".aira-table-container", ".aira-table"],
    pattern: "mixed",
    exports: ["Table", "TableHeader", "TableBody", "TableFooter", "TableHead", "TableRow", "TableCell", "TableCaption"],
    props: [
      { name: "className", type: "string", description: "Forwarded to the <table>; outer container is fixed." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Table>\n  <TableHeader>\n    <TableRow>\n      <TableHead>Name</TableHead>\n      <TableHead>Status</TableHead>\n      <TableHead>Amount</TableHead>\n    </TableRow>\n  </TableHeader>\n  <TableBody>\n    <TableRow>\n      <TableCell>Alice</TableCell>\n      <TableCell>Active</TableCell>\n      <TableCell>$100</TableCell>\n    </TableRow>\n  </TableBody>\n</Table>`,
      },
    ],
    accessibility: [
      "HTML table semântico — <thead>/<tbody>/<th>/<td> nativos. Screen-reader anuncia 'tabela com N linhas, M colunas'.",
      "TableCaption fornece contexto (ex: 'Lista de transações de janeiro'); use sempre que a tabela não é trivial.",
      "Para sortable/filtrável complexa, use o pattern DataTable que adiciona ARIA aria-sort + estados.",
      "TableContainer aplica overflow-x-auto — leitor pode ainda ler conteúdo cortado horizontalmente.",
    ],
    dos: [
      "Use TableHead para cabeçalho semântico — o `text-foreground h-10` já está aplicado via .aira-table.",
      "Hover row já é built-in via .aira-table tr; combine com onClick para linhas clicáveis (também adicione cursor-pointer).",
      "Para colunas numéricas, alinhe à direita (text-right) para facilitar leitura comparativa.",
      "Use TableCaption (mesmo visualmente escondido com sr-only) sempre — leitor precisa.",
    ],
    donts: [
      "Não use Table para layout 2D não-tabular (cards em grid). Use grid/flex.",
      "Não esconda TableHeader em mobile via display:none — perde semântica. Use container query e estado vertical.",
      "Não pinte colunas inteiras com bg fixo — quebra contraste com hover row.",
      "Não envolva TableCell em link/button — clique do row se sobrepõe; use onClick no <TableRow> com role='button'.",
    ],
};

export default meta;
