import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Data Table",
  tags: ["table", "responsive", "data", "list", "rows"],
  description:
    "Tabela data-driven responsiva. Mobile renderiza cada row como card (slots title/meta/trailing); desktop renderiza Table proper. Sem accordion — use TableList quando precisar de drill-in expansível.",
  pattern: "function",
  exports: ["DataTable"],
  props: [
    {
      name: "columns",
      type: "DataTableColumn<T>[]",
      description:
        "Definição das colunas: key, header, cell (função T → ReactNode), mobileSlot opcional (title|meta|trailing).",
    },
    {
      name: "rows",
      type: "T[]",
      description: "Array de dados. T é inferido das columns.",
    },
    {
      name: "rowKey",
      type: "(row: T) => string",
      description: "Função obrigatória pra extrair key estável de cada row.",
    },
    {
      name: "empty",
      type: "ReactNode",
      description: "Conteúdo renderizado quando rows.length === 0. Default null.",
    },
    { name: "className", type: "string", description: "Override no container." },
  ],
  examples: [
    {
      tab: "Básico (sem slots → tudo vira meta)",
      code: `<DataTable
  columns={[
    { key: 'name', header: 'Nome', cell: r => r.name },
    { key: 'email', header: 'Email', cell: r => r.email },
  ]}
  rows={users}
  rowKey={u => u.id}
/>`,
    },
    {
      tab: "Com mobileSlot (layout estruturado)",
      code: `<DataTable
  columns={[
    { key: 'study', header: 'Estudo', cell: r => r.name, mobileSlot: 'title' },
    { key: 'date', header: 'Data', cell: r => fmt(r.date), mobileSlot: 'meta' },
    { key: 'duration', header: 'Duração', cell: r => r.duration, mobileSlot: 'meta' },
    { key: 'status', header: 'Status', cell: r => <Badge>{r.status}</Badge>, mobileSlot: 'trailing' },
  ]}
  rows={executions}
  rowKey={e => e.id}
/>`,
    },
    {
      tab: "Com empty state",
      code: `<DataTable
  columns={[...]}
  rows={[]}
  rowKey={r => r.id}
  empty={<EmptyState title="Sem dados ainda" />}
/>`,
    },
  ],
  accessibility: [
    "Mobile cards usam <ul>/<li> semânticos (lista navegável por screen reader).",
    "Desktop usa <table> proper com thead/tbody — preserva a11y nativa de tabela.",
    "Sem interatividade inerente — envolva células em <button>/<a> se precisar de clique.",
  ],
  dos: [
    "Use pra listas de dados que precisam funcionar bem em mobile e desktop.",
    "Marque a coluna identificadora como mobileSlot='title'.",
    "Use mobileSlot='trailing' pra badges/ações alinhadas à direita no mobile.",
  ],
  donts: [
    "Não use pra rows com drill-in/accordion — use TableList.",
    "Não use pra markup ad-hoc sem responsividade — use Table direto.",
    "Não passe cell como ReactNode (precisa ser função pra receber a row).",
    "Não esqueça rowKey — sem ele o React não consegue reconciliar updates.",
  ],
};

export default meta;
