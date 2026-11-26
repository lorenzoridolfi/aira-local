import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { ptBR } from "date-fns/locale";
import { Calendar } from "../components/calendar";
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
  const [date, setDate] = useState<Date | undefined>(new Date());
  const [dateLocale, setDateLocale] = useState<Date | undefined>(new Date());
  const today = new Date();
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
      <Row
        label="default"
        jsx={`<Calendar mode="single" selected={date} onSelect={setDate} className="rounded-md border" />`}
        divider
      >
        <Calendar
          mode="single"
          selected={date}
          onSelect={setDate}
          className="rounded-md border w-fit"
        />
      </Row>

      <Row
        label='locale="ptBR"'
        jsx={`<Calendar mode="single" selected={date} onSelect={setDate} locale={ptBR} />`}
        divider
      >
        <Calendar
          mode="single"
          selected={dateLocale}
          onSelect={setDateLocale}
          locale={ptBR}
          className="rounded-md border w-fit"
        />
      </Row>

      <Row
        label="disabled (>= hoje)"
        jsx={`<Calendar mode="single" disabled={{ before: today }} />`}
      >
        <Calendar
          mode="single"
          disabled={{ before: today }}
          locale={ptBR}
          className="rounded-md border w-fit"
        />
      </Row>
    </div>
  );
};

export default preview;
