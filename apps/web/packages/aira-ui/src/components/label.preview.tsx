import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Input } from "../components/input";
import { Label } from "../components/label";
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
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-6 items-end flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => {
  // Label não tem variants/sizes próprias. Eixo X = states do field associado.
  const jsx = `<Label htmlFor="id">label</Label>`;
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full max-w-2xl">
      <Row label="default" jsx={jsx}>
        <div className="grid gap-1.5">
          <Label htmlFor="l-default">default</Label>
          <Input id="l-default" placeholder="placeholder" className="w-32" />
        </div>
        <div className="grid gap-1.5">
          <Label
            htmlFor="l-focus"
            className="text-ring"
          >
            focus
          </Label>
          <Input
            id="l-focus"
            placeholder="focused"
            className="w-32 ring-[3px] ring-ring/50 border-ring"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="l-error" className="text-destructive">
            error
          </Label>
          <Input
            id="l-error"
            aria-invalid="true"
            placeholder="invalid"
            className="w-32"
          />
        </div>
        <div className="group grid gap-1.5" data-disabled="true">
          <Label htmlFor="l-disabled">disabled</Label>
          <Input
            id="l-disabled"
            disabled
            placeholder="disabled"
            className="w-32"
          />
        </div>
      </Row>
    </div>
  );
};

export default preview;
