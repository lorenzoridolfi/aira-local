import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy, Info } from "lucide-react";
import { FeedCard } from "../components/feed-card";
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

const auditItems = [
  <div className="flex items-start gap-2 min-w-0" key="1">
    <Info className="size-4 shrink-0 mt-0.5 text-muted-foreground" />
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-xs text-foreground truncate">João Lima</span>
      <span className="text-[10px] font-mono text-muted-foreground truncate">
        aceitou convite · Acme · há 12min
      </span>
    </div>
  </div>,
  <div className="flex items-start gap-2 min-w-0" key="2">
    <Info className="size-4 shrink-0 mt-0.5 text-muted-foreground" />
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-xs text-foreground truncate">Maria Souza</span>
      <span className="text-[10px] font-mono text-muted-foreground truncate">
        removeu membro · Vibra · há 1h
      </span>
    </div>
  </div>,
  <div className="flex items-start gap-2 min-w-0" key="3">
    <Info className="size-4 shrink-0 mt-0.5 text-muted-foreground" />
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-xs text-foreground truncate">Sistema</span>
      <span className="text-[10px] font-mono text-muted-foreground truncate">
        tenant criado · Acme · há 3h
      </span>
    </div>
  </div>,
];

const inlineItems = [
  <div className="flex justify-between" key="1">
    <span className="text-xs text-foreground">Acme</span>
    <span className="text-xs tabular-nums text-muted-foreground">R$ 142k</span>
  </div>,
  <div className="flex justify-between" key="2">
    <span className="text-xs text-foreground">Vibra</span>
    <span className="text-xs tabular-nums text-muted-foreground">R$ 89k</span>
  </div>,
  <div className="flex justify-between" key="3">
    <span className="text-xs text-foreground">Itaú</span>
    <span className="text-xs tabular-nums text-muted-foreground">R$ 54k</span>
  </div>,
];

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row
        label="stacked"
        jsx={`<FeedCard title="..." items={[...]} onSeeAll={fn} />`}
        divider
      >
        <div className="w-[280px]">
          <FeedCard
            title="Atividades recentes"
            items={auditItems}
            onSeeAll={() => {}}
          />
        </div>
      </Row>
      <Row
        label="com subtitle"
        jsx={`<FeedCard title="..." subtitle={<span className="text-destructive">3</span>} items={...} />`}
        divider
      >
        <div className="w-[280px]">
          <FeedCard
            title="Erros de sistema"
            subtitle={<span className="text-destructive font-medium">3</span>}
            items={auditItems}
            onSeeAll={() => {}}
          />
        </div>
      </Row>
      <Row
        label="empty"
        jsx={`<FeedCard items={[]} emptyLabel="..." />`}
        divider
      >
        <div className="w-[280px]">
          <FeedCard
            title="Pagamento"
            subtitle={<span className="text-success font-medium">0</span>}
            items={[]}
            emptyLabel="Sem atrasos"
            onSeeAll={() => {}}
          />
        </div>
      </Row>
      <Row
        label='variant="inline"'
        jsx={`<FeedCard variant="inline" items={[...]} />`}
      >
        <div className="w-[280px]">
          <FeedCard
            variant="inline"
            title="Tenants ativos"
            items={inlineItems}
            onSeeAll={() => {}}
          />
        </div>
      </Row>
    </div>
  );
};

export default preview;
