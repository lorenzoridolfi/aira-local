import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Skeleton } from "../components/skeleton";
import type { CatalogPreview } from "../lib/catalog-meta";

const shapes = [
  { label: "line", jsx: `<Skeleton className="h-4 w-[250px]" />` },
  { label: "block", jsx: `<Skeleton className="h-10 w-[300px]" />` },
  { label: "circle", jsx: `<Skeleton className="size-10 rounded-full" />` },
  { label: "stack", jsx: `<Skeleton className="h-3 w-[120px]" />` },
] as const;

/** Botão pequeno de copy ao lado do label da variante. */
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
        className={`flex gap-3 items-center flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
    <Row label={shapes[0].label} jsx={shapes[0].jsx} divider>
      <Skeleton className="h-4 w-[250px]" />
      <Skeleton className="h-4 w-[200px]" />
    </Row>
    <Row label={shapes[1].label} jsx={shapes[1].jsx} divider>
      <Skeleton className="h-10 w-[300px]" />
    </Row>
    <Row label={shapes[2].label} jsx={shapes[2].jsx} divider>
      <Skeleton className="size-10 rounded-full" />
    </Row>
    <Row label={shapes[3].label} jsx={shapes[3].jsx}>
      <div className="flex gap-3 items-center">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex flex-col gap-1">
          <Skeleton className="h-3 w-[120px]" />
          <Skeleton className="h-3 w-[80px]" />
        </div>
      </div>
    </Row>
  </div>
);

export default preview;
