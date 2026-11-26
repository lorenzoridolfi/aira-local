import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { MetricCard } from "../components/metric-card";
import type { CatalogPreview } from "../lib/catalog-meta";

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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-2 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-3 items-start flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row
        label="default"
        jsx={`<MetricCard label="..." value="..." />`}
        divider
      >
        <div className="w-[180px]">
          <MetricCard label="MRR" value="R$ 142k" />
        </div>
        <div className="w-[180px]">
          <MetricCard label="Clientes ativos" value="318" />
        </div>
      </Row>
      <Row
        label='trend="up"'
        jsx={`<MetricCard label="..." value="..." subtitle="..." trend="up" />`}
        divider
      >
        <div className="w-[180px]">
          <MetricCard
            label="Receita / cliente"
            value="R$ 447"
            subtitle="+12% vs mês anterior"
            trend="up"
          />
        </div>
      </Row>
      <Row
        label='trend="down"'
        jsx={`<MetricCard label="..." value="..." subtitle="..." trend="down" />`}
        divider
      >
        <div className="w-[180px]">
          <MetricCard
            label="Churn"
            value="3.2%"
            subtitle="+0.8pp vs mês anterior"
            trend="down"
          />
        </div>
      </Row>
      <Row
        label="info"
        jsx={`<MetricCard label="..." value="..." info="..." />`}
      >
        <div className="w-[180px]">
          <MetricCard
            label="Custo IA"
            value="R$ 12k"
            subtitle="+18% vs mês anterior"
            trend="down"
            info="Soma do custo de Anthropic + OpenAI no período."
          />
        </div>
      </Row>
    </div>
  );
};

export default preview;
