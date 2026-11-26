import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Avatar, AvatarFallback } from "../components/avatar";
import { AvatarItem } from "../components/avatar-item";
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

function LeadingAvatar({ size, initials }: { size: "sm" | "md"; initials: string }) {
  return (
    <Avatar className={size === "sm" ? "h-7 w-7" : "h-8 w-8"}>
      <AvatarFallback className={size === "sm" ? "text-[10px]" : "text-xs"}>
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
    <Row
      label="md (default)"
      jsx={`<AvatarItem leading={<Avatar/>} title="..." subtitle="..." />`}
      divider
    >
      <div className="w-[220px]">
        <AvatarItem
          leading={<LeadingAvatar size="md" initials="JL" />}
          title="João Lima"
          subtitle="joao.lima@aira.com"
        />
      </div>
      <div className="w-[220px]">
        <AvatarItem
          leading={<LeadingAvatar size="md" initials="AS" />}
          title="Ana Souza com nome bem longo"
          subtitle="ana.souza.long.email@aira.com.br"
        />
      </div>
    </Row>
    <Row
      label="sm"
      jsx={`<AvatarItem size="sm" leading={<Avatar/>} title="..." subtitle="..." />`}
      divider
    >
      <div className="w-[220px]">
        <AvatarItem
          size="sm"
          leading={<LeadingAvatar size="sm" initials="DC" />}
          title="Dev customer"
          subtitle="customer-admin@dev.local"
        />
      </div>
      <div className="w-[220px]">
        <AvatarItem
          size="sm"
          leading={<LeadingAvatar size="sm" initials="MJ" />}
          title="MJV innovation"
          subtitle="mjvinnovation.com"
        />
      </div>
    </Row>
    <Row
      label="sem subtitle"
      jsx={`<AvatarItem leading={<Avatar/>} title="..." />`}
    >
      <div className="w-[220px]">
        <AvatarItem
          leading={<LeadingAvatar size="md" initials="JL" />}
          title="João Lima"
        />
      </div>
    </Row>
  </div>
);

export default preview;
