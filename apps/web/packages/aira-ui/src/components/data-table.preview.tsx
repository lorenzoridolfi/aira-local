import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Badge } from "../components/badge";
import { DataTable, type DataTableColumn } from "../components/data-table";
import type { CatalogPreview } from "../lib/catalog-meta";

function CopyVariantButton({ jsx }: { jsx: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard.writeText(jsx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copiar JSX: ${jsx}`}
      title={jsx}
      className="inline-flex items-center justify-center size-4 rounded text-muted-foreground/60 hover:text-foreground hover:bg-accent/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {copied ? (
        <Check aria-hidden="true" className="size-3 text-success" />
      ) : (
        <Copy aria-hidden="true" className="size-3" />
      )}
    </button>
  );
}

function Row({
  label,
  jsx,
  children,
  divider,
}: {
  label: string;
  jsx: string;
  children: ReactNode;
  divider?: boolean;
}) {
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-start text-tiny font-mono text-muted-foreground pr-2 pt-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className={`${divider ? "border-b border-border/60 pb-4" : ""}`}>
        {children}
      </div>
    </Fragment>
  );
}

interface DemoRow {
  id: string;
  name: string;
  date: string;
  duration: string;
  status: "concluido" | "erro" | "em_andamento";
}

const DEMO_ROWS: DemoRow[] = [
  { id: "1", name: "Estudo Jornada CX", date: "12/05/2026", duration: "2h 14min", status: "concluido" },
  { id: "2", name: "Persona Cliente Premium", date: "10/05/2026", duration: "45min", status: "em_andamento" },
  { id: "3", name: "Pesquisa quali — Onboarding", date: "08/05/2026", duration: "—", status: "erro" },
];

const STATUS_MAP = {
  concluido: { label: "Concluído", variant: "success" as const },
  erro: { label: "Erro", variant: "error" as const },
  em_andamento: { label: "Em andamento", variant: "info" as const },
};

const COLUMNS_WITH_SLOTS: DataTableColumn<DemoRow>[] = [
  { key: "name", header: "Estudo", cell: (r) => r.name, mobileSlot: "title" },
  { key: "date", header: "Data", cell: (r) => r.date, mobileSlot: "meta" },
  { key: "duration", header: "Duração", cell: (r) => r.duration, mobileSlot: "meta" },
  {
    key: "status",
    header: "Status",
    cell: (r) => {
      const s = STATUS_MAP[r.status];
      return <Badge variant={s.variant}>{s.label}</Badge>;
    },
    mobileSlot: "trailing",
  },
];

const COLUMNS_BASIC: DataTableColumn<DemoRow>[] = [
  { key: "name", header: "Estudo", cell: (r) => r.name },
  { key: "date", header: "Data", cell: (r) => r.date },
];

interface Variant {
  label: string;
  jsx: string;
  render: ReactNode;
}

const variants: Variant[] = [
  {
    label: "com slots",
    jsx: `<DataTable
  columns={[
    { key:'name', ..., mobileSlot:'title' },
    { key:'date', ..., mobileSlot:'meta' },
    { key:'status', ..., mobileSlot:'trailing' },
  ]}
  rows={...}
  rowKey={r => r.id}
/>`,
    render: <DataTable columns={COLUMNS_WITH_SLOTS} rows={DEMO_ROWS} rowKey={(r) => r.id} />,
  },
  {
    label: "sem slots",
    jsx: `<DataTable
  columns={[
    { key:'name', header:'Estudo', cell: r => r.name },
    { key:'date', header:'Data', cell: r => r.date },
  ]}
  rows={...}
  rowKey={r => r.id}
/>`,
    render: <DataTable columns={COLUMNS_BASIC} rows={DEMO_ROWS} rowKey={(r) => r.id} />,
  },
  {
    label: "empty",
    jsx: `<DataTable
  columns={[...]}
  rows={[]}
  rowKey={r => r.id}
  empty={<p>Sem dados</p>}
/>`,
    render: (
      <DataTable
        columns={COLUMNS_WITH_SLOTS}
        rows={[]}
        rowKey={(r) => r.id}
        empty={<p className="text-sm text-muted-foreground">Sem dados ainda.</p>}
      />
    ),
  },
];

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
    {variants.map((v, i) => (
      <Row
        key={v.label}
        label={v.label}
        jsx={v.jsx}
        divider={i < variants.length - 1}
      >
        {v.render}
      </Row>
    ))}
  </div>
);

export default preview;
