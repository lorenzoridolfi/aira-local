import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Switch } from "../components/switch";
import type { CatalogPreview } from "../lib/catalog-meta";

/* Grupo B (binary). Size herdado do seletor do catalog.
   Eixo X — unchecked / checked / disabled / disabled+checked. */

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
}: {
  label: string;
  jsx: string;
  children: ReactNode;
}) {
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className="flex gap-6 items-center flex-wrap">{children}</div>
    </Fragment>
  );
}

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "sm") as "xs" | "sm" | "md";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      <Row label="default" jsx={`<Switch size="${s}" />`}>
        <Switch size={s} aria-label="unchecked" />
        <Switch size={s} defaultChecked aria-label="checked" />
        <Switch size={s} disabled aria-label="disabled" />
        <Switch size={s} disabled defaultChecked aria-label="disabled checked" />
      </Row>
    </div>
  );
};

export default preview;
