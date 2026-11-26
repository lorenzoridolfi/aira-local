import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { LayoutGrid } from "../components/layout-grid";
import type { CatalogPreview } from "../lib/catalog-meta";

const cols = [2, 3, 4] as const;

interface Variant {
  label: string;
  jsx: string;
  cols: 2 | 3 | 4;
  lgCols?: 2 | 3 | 4 | 5 | 6;
  count: number;
}

const variants: Variant[] = [
  ...cols.map<Variant>((c) => ({
    label: `cols=${c}`,
    jsx: `<LayoutGrid cols={${c}} gap="sm">items</LayoutGrid>`,
    cols: c,
    count: c,
  })),
  {
    label: "cols=2 lgCols=4",
    jsx: `<LayoutGrid cols={2} lgCols={4} gap="sm">items</LayoutGrid>`,
    cols: 2,
    lgCols: 4,
    count: 4,
  },
];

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
      <div
        className={`${divider ? "border-b border-border/60 pb-4" : ""}`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
    {variants.map((v, i) => (
      <Row
        key={v.label}
        label={v.label}
        jsx={v.jsx}
        divider={i < variants.length - 1}
      >
        <LayoutGrid cols={v.cols} lgCols={v.lgCols} gap="sm">
          {Array.from({ length: v.count }).map((_, j) => (
            <div
              key={j}
              className="rounded-md border border-border bg-card px-3 py-2 text-tiny font-mono text-muted-foreground text-center"
            >
              item {j + 1}
            </div>
          ))}
        </LayoutGrid>
      </Row>
    ))}
  </div>
);

export default preview;
