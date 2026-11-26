import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Alert, AlertTitle, AlertDescription } from "./alert";
import type { CatalogPreview } from "../lib/catalog-meta";

/* Eixo Y — variants do alert.tsx (cva).
   Alert não tem "hover/disabled" — é container persistente. Para manter o
   padrão de grid Row × states, mostramos uma única coluna com o alert
   completo (title + description). Alinha com o spec "1 demo claro" quando
   não há states aplicáveis ao componente. */

const variants = [
  "default",
  "success",
  "warning",
  "destructive",
  "error",
  "info",
] as const;

type Variant = (typeof variants)[number];

const titleByVariant: Record<Variant, string> = {
  default: "Default",
  success: "Success",
  warning: "Warning",
  destructive: "Error",
  error: "Error",
  info: "Info",
};

const descByVariant: Record<Variant, string> = {
  default: "Default alert message.",
  success: "Operation completed.",
  warning: "Proceed with caution.",
  destructive: "Something went wrong.",
  error: "Alias semântico de destructive.",
  info: "For your information.",
};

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
      <span className="flex items-center gap-1.5 justify-self-end self-start text-tiny font-mono text-muted-foreground pr-2 pt-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex flex-col gap-2 w-full max-w-lg ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "default") as "xs" | "default" | "md";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
      {variants.map((v, i) => {
        const title = titleByVariant[v];
        const desc = descByVariant[v];
        const variantAttr = v === "default" ? "" : ` variant="${v}"`;
        const jsx = `<Alert${variantAttr}><AlertTitle>${title}</AlertTitle><AlertDescription>${desc}</AlertDescription></Alert>`;
        return (
          <Row
            key={v}
            label={v}
            jsx={jsx}
            divider={i < variants.length - 1}
          >
            <Alert variant={v === "default" ? undefined : v} size={s}>
              <AlertTitle>{title}</AlertTitle>
              <AlertDescription>{desc}</AlertDescription>
            </Alert>
          </Row>
        );
      })}
    </div>
  );
};

export default preview;
