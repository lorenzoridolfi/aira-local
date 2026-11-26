import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "./button";
import type { CatalogPreview } from "../lib/catalog-meta";

type ButtonSize = "xs" | "sm" | "md" | "lg";

const variants = [
  "default",
  "secondary",
  "outline",
  "ghost",
  "destructive",
  "success",
  "link",
  "dashed",
  "nav",
] as const;
type Variant = (typeof variants)[number];

const hoverClass: Record<Variant, string> = {
  default: "bg-primary-hover",
  destructive: "bg-destructive/10 dark:bg-destructive/20",
  success: "bg-success/10 dark:bg-success/20",
  outline: "bg-accent/10 dark:bg-accent/20 text-accent-foreground",
  secondary: "bg-accent/10 dark:bg-accent/20",
  ghost: "bg-accent/10 dark:bg-accent/20 text-accent-foreground",
  link: "underline",
  dashed: "bg-primary/10 border-primary text-primary",
  nav: "bg-accent/10 dark:bg-accent/20",
};

const focusClass = "ring-[3px] ring-ring/50 border-ring";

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
  // Subgrid + col-span-2 preserva alinhamento vertical entre label e
  // toggles mesmo quando o divider aplica padding-bottom na row inteira.
  return (
    <div
      className={`col-span-2 grid grid-cols-subgrid items-center gap-x-4 ${
        divider ? "border-b border-border/60 pb-4" : ""
      }`}
    >
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className="flex gap-3 items-center flex-wrap">{children}</div>
    </div>
  );
}

/* ─────────────────── Actions mode ───────────────────
   1 botão por variant, 100% interativo. onClick incrementa um contador
   local — feedback visual de click + ripple natural do hover/active. */

function ActionsMode({ size }: { size: ButtonSize }) {
  const [clicks, setClicks] = useState<Record<Variant, number>>(() =>
    Object.fromEntries(variants.map((v) => [v, 0])) as Record<Variant, number>,
  );
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => {
        const divider = i < variants.length - 1;
        const onClick = () => setClicks((c) => ({ ...c, [v]: c[v] + 1 }));
        const count = clicks[v];
        return (
          <Row
            key={v}
            label={v}
            jsx={`<Button variant="${v}" onClick={...}>label</Button>`}
            divider={divider}
          >
            <Button variant={v} size={size} onClick={onClick}>
              {count > 0 ? `clicked ${count}` : v}
            </Button>
          </Row>
        );
      })}
    </div>
  );
}

/* ─────────────────── Variants mode ───────────────────
   Matriz: variant × state (default/hover/focus/disabled/loading). */

function VariantsMode({ size }: { size: ButtonSize }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => (
        <Row
          key={v}
          label={v}
          jsx={`<Button variant="${v}">label</Button>`}
          divider={i < variants.length - 1}
        >
          <Button variant={v} size={size}>
            default
          </Button>
          <Button variant={v} size={size} className={hoverClass[v]}>
            hover
          </Button>
          <Button variant={v} size={size} className={focusClass}>
            focus
          </Button>
          <Button variant={v} size={size} disabled>
            disabled
          </Button>
          <Button variant={v} size={size} isLoading>
            loading
          </Button>
        </Row>
      ))}
    </div>
  );
}

const preview: CatalogPreview = ({ size, mode }) => {
  const s = (size ?? "md") as ButtonSize;
  const m = (mode ?? "Actions").toLowerCase();
  if (m === "variants") return <VariantsMode size={s} />;
  return <ActionsMode size={s} />;
};

export default preview;
