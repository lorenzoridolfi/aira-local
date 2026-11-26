import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { LabeledProgress } from "../components/labeled-progress";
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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-1 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex flex-col gap-3 ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
    <Row
      label="label + meta"
      jsx={`<LabeledProgress label="seats" value={42} meta="12 / 100 · 12%" />`}
      divider
    >
      <LabeledProgress
        label="seats"
        value={42}
        meta="42 / 100 · 42%"
        className="w-full max-w-xs"
      />
    </Row>
    <Row
      label="label only"
      jsx={`<LabeledProgress label="upload" value={70} />`}
      divider
    >
      <LabeledProgress label="upload" value={70} className="w-full max-w-xs" />
    </Row>
    <Row
      label="thin bar"
      jsx={`<LabeledProgress label="storage" value={88} progressClassName="h-1" />`}
    >
      <LabeledProgress
        label="storage"
        value={88}
        meta="8.8 / 10 GB"
        progressClassName="h-1"
        className="w-full max-w-xs"
      />
    </Row>
  </div>
);

export default preview;
