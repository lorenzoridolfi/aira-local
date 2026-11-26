import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "../components/button";
import { Input } from "../components/input";
import { Label } from "../components/label";
import { Popover, PopoverContent, PopoverTrigger } from "../components/popover";
import type { CatalogPreview } from "../lib/catalog-meta";

const sides = ["top", "right", "bottom", "left"] as const;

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
    {sides.map((side, i) => (
      <Row
        key={side}
        label={side}
        jsx={`<Popover><PopoverTrigger>abrir</PopoverTrigger><PopoverContent side="${side}">conteúdo</PopoverContent></Popover>`}
        divider={i < sides.length - 1}
      >
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">abrir {side}</Button>
          </PopoverTrigger>
          <PopoverContent side={side} className="w-64">
            <div className="flex flex-col gap-3">
              <div className="grid gap-2">
                <Label>Largura</Label>
                <Input defaultValue="100%" />
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </Row>
    ))}
  </div>
);

export default preview;
