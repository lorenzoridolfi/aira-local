import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "../components/select";
import type { CatalogPreview } from "../lib/catalog-meta";

const sizes = ["sm", "default"] as const;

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

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full max-w-md">
      {sizes.map((sz, i) => (
        <Row
          key={sz}
          label={sz}
          jsx={`<SelectTrigger size="${sz}">value</SelectTrigger>`}
          divider={i < sizes.length - 1}
        >
          <Select>
            <SelectTrigger size={sz} className="w-[160px]">
              <SelectValue placeholder="selecione" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>frutas</SelectLabel>
                <SelectItem value="apple">maçã</SelectItem>
                <SelectItem value="banana">banana</SelectItem>
                <SelectItem value="orange">laranja</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select defaultValue="apple">
            <SelectTrigger size={sz} className="w-[160px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="apple">maçã</SelectItem>
              <SelectItem value="banana">banana</SelectItem>
            </SelectContent>
          </Select>
          <Select disabled>
            <SelectTrigger size={sz} className="w-[160px]">
              <SelectValue placeholder="disabled" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="x">x</SelectItem>
            </SelectContent>
          </Select>
        </Row>
      ))}
    </div>
  );
};

export default preview;
