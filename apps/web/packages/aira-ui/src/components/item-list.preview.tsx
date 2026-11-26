import { Fragment, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Copy, Info, ShieldAlert } from "lucide-react";
import { ItemList, ItemRow, ItemRowDetail } from "../components/item-list";
import type { CatalogPreview } from "../lib/catalog-meta";

const events = [
  {
    id: "evt_8a31",
    severity: "critical" as const,
    icon: <ShieldAlert />,
    event: "tenant.member.role.elevated",
    actor: "franklin@mjv.com",
    detail: "customer-member → customer-admin",
    timestamp: "2026-05-11 14:22:08",
  },
  {
    id: "evt_8a30",
    severity: "warning" as const,
    icon: <AlertTriangle />,
    event: "tenant.api_key.rotated",
    actor: "mjv-admin · ana@mjv.com",
    detail: "rotação manual — chave anterior revogada",
    timestamp: "2026-05-11 13:47:55",
  },
  {
    id: "evt_8a2f",
    severity: "info" as const,
    icon: <Info />,
    event: "tenant.member.invited",
    actor: "franklin@mjv.com",
    detail: "novo@acme.com · role=customer-member",
    timestamp: "2026-05-11 11:02:14",
  },
];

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
      <span className="flex items-center gap-1.5 justify-self-end self-start mt-3 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className="w-full max-w-2xl">{children}</div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
    <Row
      label="default"
      jsx={`<ItemList type="multiple"><ItemRow value="id" icon={icon} title="título" meta="meta" subtitle="subtítulo"><ItemRowDetail>detalhes</ItemRowDetail></ItemRow></ItemList>`}
    >
      <ItemList type="multiple" defaultValue={["evt_8a31"]}>
        {events.map((e) => (
          <ItemRow
            key={e.id}
            value={e.id}
            icon={e.icon}
            title={e.event}
            meta={e.timestamp}
            subtitle={
              <>
                {e.actor} · {e.detail}
              </>
            }
          >
            <ItemRowDetail>
              {`event:     ${e.event}
severity:  ${e.severity}
actor:     ${e.actor}
timestamp: ${e.timestamp}
detail:    ${e.detail}
event_id:  ${e.id}`}
            </ItemRowDetail>
          </ItemRow>
        ))}
      </ItemList>
    </Row>
  </div>
);

export default preview;
