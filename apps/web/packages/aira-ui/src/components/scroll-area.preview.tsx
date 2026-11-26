import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { ScrollArea } from "../components/scroll-area";
import type { CatalogPreview } from "../lib/catalog-meta";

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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-2 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-3 items-start ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => {
  // ScrollArea é primitivo Radix sem variants. 1 demo com overflow vertical.
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-2xl">
      <Row
        label="default"
        jsx={`<ScrollArea><div>…</div></ScrollArea>`}
      >
        <ScrollArea className="h-48 w-64 rounded-md border p-3">
          <div className="flex flex-col gap-2">
            {Array.from({ length: 30 }, (_, i) => (
              <div key={i} className="text-sm text-muted-foreground">
                item {i + 1} — texto para forçar scroll vertical
              </div>
            ))}
          </div>
        </ScrollArea>
      </Row>
    </div>
  );
};

export default preview;
