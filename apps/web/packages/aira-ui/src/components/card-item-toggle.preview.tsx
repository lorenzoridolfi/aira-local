import { Fragment, useState, type ReactNode } from "react";
import { Bell, Check, Copy, Lock, Mail, Shield, Sparkles } from "lucide-react";
import { CardItemToggle } from "../components/card-item-toggle";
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
        className={`flex flex-col gap-2 ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "sm") as "xs" | "sm" | "md";
  const [notif, setNotif] = useState(true);
  const [emails, setEmails] = useState(true);
  const [shield, setShield] = useState(false);

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-2xl">
      <Row
        label="default"
        jsx={`<CardItemToggle title="..." description="..." icon={<Bell />} checked onCheckedChange />`}
        divider
      >
        <CardItemToggle
          size={s}
          title="Receber notificações"
          description="Atualizações e alertas por email."
          icon={<Bell />}
          checked={notif}
          onCheckedChange={setNotif}
        />
        <CardItemToggle
          size={s}
          title="Marketing"
          description="Novidades e promoções."
          icon={<Mail />}
          checked={emails}
          onCheckedChange={setEmails}
        />
      </Row>
      <Row
        label="sem description"
        jsx={`<CardItemToggle title="..." icon={...} checked onCheckedChange />`}
        divider
      >
        <CardItemToggle
          size={s}
          title="Two-factor authentication"
          icon={<Shield />}
          checked={shield}
          onCheckedChange={setShield}
        />
      </Row>
      <Row
        label="sem icon"
        jsx={`<CardItemToggle title="..." checked onCheckedChange />`}
        divider
      >
        <CardItemToggle
          size={s}
          title="Modo escuro"
          checked={false}
          onCheckedChange={() => {}}
        />
      </Row>
      <Row
        label="disabled (informativo)"
        jsx={`<CardItemToggle title="..." icon={<Lock />} disabled />`}
      >
        <CardItemToggle
          size={s}
          title="Aira Insights"
          description="Plano superior necessário."
          icon={<Lock />}
          checked={false}
          onCheckedChange={() => {}}
          disabled
        />
        <CardItemToggle
          size={s}
          title="Radar Trends"
          description="Em breve."
          icon={<Sparkles />}
          checked={false}
          onCheckedChange={() => {}}
          disabled
        />
      </Row>
    </div>
  );
};

export default preview;
