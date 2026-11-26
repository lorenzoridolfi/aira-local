import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Separator } from "../components/separator";
import type { CatalogPreview } from "../lib/catalog-meta";

const orientations = ["horizontal", "vertical"] as const;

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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-1 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-3 items-center ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => {
  // Separator não tem variants (eixo Y = orientation, único prop com cva-like behavior).
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full max-w-2xl">
      {orientations.map((o, i) => (
        <Row
          key={o}
          label={o}
          jsx={`<Separator orientation="${o}" />`}
          divider={i < orientations.length - 1}
        >
          {o === "horizontal" ? (
            <div className="flex flex-col gap-2 w-full max-w-sm">
              <span className="text-sm text-muted-foreground">acima</span>
              <Separator />
              <span className="text-sm text-muted-foreground">abaixo</span>
            </div>
          ) : (
            <div className="flex h-8 items-center gap-3">
              <span className="text-sm text-muted-foreground">esquerda</span>
              <Separator orientation="vertical" />
              <span className="text-sm text-muted-foreground">centro</span>
              <Separator orientation="vertical" />
              <span className="text-sm text-muted-foreground">direita</span>
            </div>
          )}
        </Row>
      ))}
    </div>
  );
};

export default preview;
