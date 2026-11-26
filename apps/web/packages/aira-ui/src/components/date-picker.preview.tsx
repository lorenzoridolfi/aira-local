import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { DatePicker } from "../components/date-picker";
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

const preview: CatalogPreview = () => {
  const [value, setValue] = useState("");
  const [valueWithMin, setValueWithMin] = useState("");
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
      <Row
        label="default"
        jsx={`<DatePicker value={value} onChange={setValue} />`}
        divider
      >
        <div className="w-[260px]">
          <DatePicker value={value} onChange={setValue} />
        </div>
      </Row>

      <Row
        label="placeholder"
        jsx={`<DatePicker value="" onChange={...} placeholder="Escolha uma data" />`}
        divider
      >
        <div className="w-[260px]">
          <DatePicker
            value=""
            onChange={() => {}}
            placeholder="Escolha uma data"
          />
        </div>
      </Row>

      <Row
        label="disabled"
        jsx={`<DatePicker value="${today}" onChange={...} disabled />`}
        divider
      >
        <div className="w-[260px]">
          <DatePicker value={today} onChange={() => {}} disabled />
        </div>
      </Row>

      <Row
        label="minIso (≥ hoje)"
        jsx={`<DatePicker value={value} onChange={setValue} minIso="${today}" />`}
      >
        <div className="w-[260px]">
          <DatePicker
            value={valueWithMin}
            onChange={setValueWithMin}
            minIso={today}
          />
        </div>
      </Row>
    </div>
  );
};

export default preview;
