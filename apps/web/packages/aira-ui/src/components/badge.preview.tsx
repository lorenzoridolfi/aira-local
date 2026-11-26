import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Badge } from "./badge";
import type { CatalogPreview } from "../lib/catalog-meta";

/* Eixo Y — variants do badge.tsx (cva).
   Badge é decorativo (rounded-full, span) — sem estados interativos.
   Para chips clicáveis/removíveis com hover, use o componente Chip. */

const variants = [
  "default",
  "secondary",
  "outline",
  "success",
  "warning",
  "info",
  "error",
  "custom",
] as const;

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

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "xs") as "2xs" | "xs" | "sm";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => {
        // Prioridade 1 (naming-conventions): semantic axis → children = nome do variant.
        // Prioridade 2: badge decorativo → children = "text".
        const SEMANTIC = ["success", "warning", "info", "error"] as const;
        const label = (SEMANTIC as readonly string[]).includes(v) ? v : "text";
        const jsx =
          v === "custom"
            ? `<Badge variant="custom" tone="orange">text</Badge>`
            : `<Badge variant="${v}">${label}</Badge>`;
        return (
          <Row
            key={v}
            label={v}
            jsx={jsx}
            divider={i < variants.length - 1}
          >
            {v === "custom" ? (
              <Badge variant="custom" tone="orange" size={s}>text</Badge>
            ) : (
              <Badge variant={v} size={s}>{label}</Badge>
            )}
          </Row>
        );
      })}
    </div>
  );
};

export default preview;
