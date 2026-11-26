import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { ViewModeToggle, type ViewMode } from "../patterns/view-mode-toggle";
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

const JSX_CANONICAL = `<ViewModeToggle viewMode={mode} onViewModeChange={setMode} />`;

/* ─────────────────── Actions mode (default) ───────────────────
   ViewModeToggle interativo — click alterna grid ↔ list. */

function ActionsMode() {
  const [mode, setMode] = useState<ViewMode>("grid");
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      <Row label="interactive" jsx={JSX_CANONICAL}>
        <ViewModeToggle viewMode={mode} onViewModeChange={setMode} />
        <p className="text-caption text-muted-foreground">
          Mode atual: <code className="font-mono">{mode}</code>
        </p>
      </Row>
    </div>
  );
}

/* ─────────────────── Variants mode ───────────────────
   Estados forçados — grid selecionado, list selecionado, disabled. */

function VariantsMode() {
  const noop = () => {};
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      <Row
        label="grid selected"
        jsx={`<ViewModeToggle viewMode="grid" onViewModeChange={...} />`}
        divider
      >
        <ViewModeToggle viewMode="grid" onViewModeChange={noop} />
      </Row>
      <Row
        label="list selected"
        jsx={`<ViewModeToggle viewMode="list" onViewModeChange={...} />`}
      >
        <ViewModeToggle viewMode="list" onViewModeChange={noop} />
      </Row>
    </div>
  );
}

const preview: CatalogPreview = ({ mode }) => {
  const m = (mode ?? "Actions").toLowerCase();
  if (m === "variants") return <VariantsMode />;
  return <ActionsMode />;
};

export default preview;
