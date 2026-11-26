import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy, Layers, SlidersHorizontal, X } from "lucide-react";
import { IconButton } from "../components/icon-button";
import type { CatalogPreview } from "../lib/catalog-meta";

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
  const [active, setActive] = useState(false);

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row
        label="sizes"
        jsx={`<IconButton label="..." size="xs|sm|md"><Icon/></IconButton>`}
        divider
      >
        <IconButton label="xs (28)" size="xs">
          <SlidersHorizontal />
        </IconButton>
        <IconButton label="sm (32)" size="sm">
          <SlidersHorizontal />
        </IconButton>
        <IconButton label="md (40)" size="md">
          <SlidersHorizontal />
        </IconButton>
      </Row>

      <Row
        label="variants"
        jsx={`<IconButton label="..." variant="ghost|secondary|outline"><Icon/></IconButton>`}
        divider
      >
        <IconButton label="ghost (default)">
          <Layers />
        </IconButton>
        <IconButton label="secondary" variant="secondary">
          <Layers />
        </IconButton>
        <IconButton label="outline" variant="outline">
          <Layers />
        </IconButton>
      </Row>

      <Row
        label="isActive"
        jsx={`<IconButton label="..." isActive={state} onClick={toggle}><Icon/></IconButton>`}
        divider
      >
        <IconButton
          label="Toggle knowledge"
          isActive={active}
          onClick={() => setActive((s) => !s)}
        >
          <Layers />
        </IconButton>
        <span className="text-tiny text-muted-foreground">
          aria-pressed={String(active)}
        </span>
      </Row>

      <Row
        label="sem animação"
        jsx={`<IconButton label="..." animate={false}><Icon/></IconButton>`}
        divider
      >
        <IconButton label="Sem scale" animate={false}>
          <X />
        </IconButton>
      </Row>

      <Row
        label="sem tooltip"
        jsx={`<IconButton label="..." tooltip={false}><Icon/></IconButton>`}
      >
        <IconButton label="aria-label only" tooltip={false}>
          <X />
        </IconButton>
        <span className="text-tiny text-muted-foreground">
          (aria-label segue presente)
        </span>
      </Row>
    </div>
  );
};

export default preview;
