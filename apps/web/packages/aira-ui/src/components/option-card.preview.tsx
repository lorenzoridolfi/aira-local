import { Fragment, useState, type ReactNode } from "react";
import { CalendarClock, Check, Copy, Sparkles, Star } from "lucide-react";
import { OptionCard, OptionCardGroup } from "../components/option-card";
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

/**
 * Preview reativo a `mode` (cols=2 | cols=3 | cols=4).
 * Cada mode muda o layout do grupo mantendo o conjunto de opções —
 * permite ver como o componente se distribui em diferentes grids.
 */
const preview: CatalogPreview = ({ mode }) => {
  const cols: 2 | 3 | 4 = mode === "cols=3" ? 3 : mode === "cols=4" ? 4 : 2;
  const [plan, setPlan] = useState("trial");

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
      <Row
        label={`cols=${cols}`}
        jsx={`<OptionCardGroup cols={${cols}} value={plan} onValueChange={setPlan}><OptionCard value="trial" title="trial" /></OptionCardGroup>`}
        divider
      >
        <OptionCardGroup
          cols={cols}
          value={plan}
          onValueChange={setPlan}
          aria-label="plan"
          className="w-full max-w-2xl"
        >
          <OptionCard
            value="trial"
            title="trial"
            subtitle="14 days on plan P"
            icon={<CalendarClock className="size-4" />}
          />
          <OptionCard
            value="p"
            title="P"
            subtitle="20 seats · 100M tokens"
            meta="R$ 49/mo"
          />
          <OptionCard
            value="m"
            title="M"
            subtitle="50 seats · 500M tokens"
            meta="R$ 149/mo"
            icon={<Sparkles className="size-4" />}
          />
          <OptionCard
            value="g"
            title="G"
            subtitle="200 seats · 2B tokens"
            meta="R$ 499/mo"
            icon={<Star className="size-4" />}
          />
        </OptionCardGroup>
      </Row>
      <Row
        label="disabled"
        jsx={`<OptionCard value="locked" title="locked" disabled />`}
      >
        <OptionCardGroup
          cols={2}
          value="active"
          onValueChange={() => {}}
          aria-label="state"
          className="w-full max-w-md"
        >
          <OptionCard
            value="active"
            title="available"
            subtitle="can be selected"
          />
          <OptionCard
            value="locked"
            title="locked"
            subtitle="upgrade required"
            disabled
          />
        </OptionCardGroup>
      </Row>
    </div>
  );
};

export default preview;
