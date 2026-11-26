import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { SegmentedControl } from "./segmented-control";
import type { CatalogPreview } from "../lib/catalog-meta";

/* segmented-control.tsx NÃO usa cva — não há variants nem sizes reais.
   Aplicamos a versão simplificada do spec (grupo C/E): 1 demo + CopyVariantButton
   no label. A "row" mostra apenas o componente em uso real (controlled). */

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
      <div className="flex gap-3 items-center flex-wrap">{children}</div>
    </Fragment>
  );
}

const jsxSnippet = `<SegmentedControl
  options={[
    { value: "day", label: "Dia" },
    { value: "week", label: "Semana" },
    { value: "month", label: "Mês" },
  ]}
  value={value}
  onChange={setValue}
/>`;

const preview: CatalogPreview = () => {
  const [value, setValue] = useState("day");
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      <Row label="default" jsx={jsxSnippet}>
        <SegmentedControl
          options={[
            { value: "day", label: "Dia" },
            { value: "week", label: "Semana" },
            { value: "month", label: "Mês" },
          ]}
          value={value}
          onChange={setValue}
        />
      </Row>
    </div>
  );
};

export default preview;
