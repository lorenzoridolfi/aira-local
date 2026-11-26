import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { NativeSelect } from "../components/native-select";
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

const options = (
  <>
    <option>opção 1</option>
    <option>opção 2</option>
    <option>opção 3</option>
  </>
);

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full max-w-md">
      <Row label="default" jsx={`<NativeSelect>options</NativeSelect>`} divider>
        <NativeSelect className="max-w-[180px]">{options}</NativeSelect>
      </Row>
      <Row label="disabled" jsx={`<NativeSelect disabled>options</NativeSelect>`}>
        <NativeSelect disabled className="max-w-[180px]">
          {options}
        </NativeSelect>
      </Row>
    </div>
  );
};

export default preview;
