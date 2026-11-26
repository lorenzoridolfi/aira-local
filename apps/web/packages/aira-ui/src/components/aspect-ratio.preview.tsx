import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { AspectRatio } from "../components/aspect-ratio";
import type { CatalogPreview } from "../lib/catalog-meta";

const ratios = [
  { label: "16:9", value: 16 / 9, jsx: `<AspectRatio ratio={16 / 9}>conteúdo</AspectRatio>` },
  { label: "1:1", value: 1, jsx: `<AspectRatio ratio={1}>conteúdo</AspectRatio>` },
  { label: "4:3", value: 4 / 3, jsx: `<AspectRatio ratio={4 / 3}>conteúdo</AspectRatio>` },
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

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
    {ratios.map((r, i) => (
      <Row
        key={r.label}
        label={r.label}
        jsx={r.jsx}
        divider={i < ratios.length - 1}
      >
        <div className="w-48">
          <AspectRatio
            ratio={r.value}
            className="bg-muted rounded-md flex items-center justify-center text-tiny font-mono text-muted-foreground"
          >
            {r.label}
          </AspectRatio>
        </div>
      </Row>
    ))}
  </div>
);

export default preview;
