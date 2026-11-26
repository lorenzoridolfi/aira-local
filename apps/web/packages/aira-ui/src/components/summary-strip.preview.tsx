import { Fragment, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { Badge } from "../components/badge";
import { SummaryStrip } from "../components/summary-strip";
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
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className={`${divider ? "border-b border-border/60 pb-4" : ""}`}>
        {children}
      </div>
    </Fragment>
  );
}

interface Variant {
  label: string;
  jsx: string;
  render: ReactNode;
}

const variants: Variant[] = [
  {
    label: "title + trailing",
    jsx: `<SummaryStrip
  title="Plano Pro"
  trailing={<Badge variant="success">Ativo</Badge>}
/>`,
    render: (
      <SummaryStrip
        title="Plano Pro"
        trailing={<Badge variant="success">Ativo</Badge>}
      />
    ),
  },
  {
    label: "+ description",
    jsx: `<SummaryStrip
  title="Plano Pro"
  description="Renova em 14 dias"
  trailing={<Badge variant="success">Ativo</Badge>}
/>`,
    render: (
      <SummaryStrip
        title="Plano Pro"
        description="Renova em 14 dias"
        trailing={<Badge variant="success">Ativo</Badge>}
      />
    ),
  },
  {
    label: "+ leading",
    jsx: `<SummaryStrip
  leading={<AlertTriangle className="size-4 text-warning" />}
  title="2 faturas em atraso"
  description="Cliente pode ser pausado em 7 dias"
  trailing={<Badge variant="warning">Atenção</Badge>}
/>`,
    render: (
      <SummaryStrip
        leading={<AlertTriangle className="size-4 text-warning" />}
        title="2 faturas em atraso"
        description="Cliente pode ser pausado em 7 dias"
        trailing={<Badge variant="warning">Atenção</Badge>}
      />
    ),
  },
  {
    label: "sem trailing",
    jsx: `<SummaryStrip
  title="Workspace Itaú"
  description="3 membros · 12 estudos"
/>`,
    render: (
      <SummaryStrip
        title="Workspace Itaú"
        description="3 membros · 12 estudos"
      />
    ),
  },
];

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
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
