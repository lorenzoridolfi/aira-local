import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { ToggleStatus } from "./toggle-status";
import type { CatalogPreview } from "../lib/catalog-meta";

/* Eixo Y — padrões de uso (combinação activeTone × inactiveTone).
   Eixo X — inactive / active / disabled-inactive / disabled-active.
   Size herdado do Button (default 'xs'). */

const patterns = [
  {
    key: "ativo/inativo",
    activeTone: "success" as const,
    inactiveTone: "muted" as const,
    activeLabel: "ativo",
    inactiveLabel: "inativo",
    jsx: `<ToggleStatus active={active} onToggle={setActive} activeAriaLabel="…" inactiveAriaLabel="…" />`,
  },
  {
    key: "ativo/pausado",
    activeTone: "success" as const,
    inactiveTone: "warning" as const,
    activeLabel: "Cliente ativo",
    inactiveLabel: "Conta pausada",
    jsx: `<ToggleStatus active={active} onToggle={setActive} inactiveTone="warning" activeLabel="Cliente ativo" inactiveLabel="Conta pausada" activeAriaLabel="…" inactiveAriaLabel="…" />`,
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

const ariaProps = {
  activeAriaLabel: "Desativar",
  inactiveAriaLabel: "Ativar",
} as const;

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {patterns.map((p, i) => (
        <PatternRow
          key={p.key}
          pattern={p}
          divider={i < patterns.length - 1}
        />
      ))}
    </div>
  );
};

function PatternRow({
  pattern,
  divider,
}: {
  pattern: (typeof patterns)[number];
  divider?: boolean;
}) {
  const [a, setA] = useState(false);
  const [b, setB] = useState(true);
  const common = {
    activeTone: pattern.activeTone,
    inactiveTone: pattern.inactiveTone,
    activeLabel: pattern.activeLabel,
    inactiveLabel: pattern.inactiveLabel,
    ...ariaProps,
  };
  return (
    <Row label={pattern.key} jsx={pattern.jsx} divider={divider}>
      <ToggleStatus active={a} onToggle={setA} {...common} />
      <ToggleStatus active={b} onToggle={setB} {...common} />
      <ToggleStatus active={false} onToggle={() => {}} disabled {...common} />
      <ToggleStatus active onToggle={() => {}} disabled {...common} />
    </Row>
  );
}

export default preview;
