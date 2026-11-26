import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy, Moon, Sun } from "lucide-react";
import { ToggleIcon } from "./toggle-icon";
import type { CatalogPreview } from "../lib/catalog-meta";

/* Eixo Y — variants do Toggle subjacente: default | outline.
   Eixo X — unpressed (sun) / pressed (moon) / disabled / disabled+pressed.
   Size herdado do seletor do catalog. */

const variants = ["default", "outline"] as const;
type Variant = (typeof variants)[number];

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
  const s = (size ?? "default") as "default" | "sm" | "xs" | "2xs" | "lg";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => (
        <VariantRow
          key={v}
          variant={v}
          size={s}
          jsx={`<ToggleIcon variant="${v}" unpressedIcon={<Sun />} pressedIcon={<Moon />} aria-label="Toggle theme" />`}
          divider={i < variants.length - 1}
        />
      ))}
    </div>
  );
};

function VariantRow({
  variant,
  size,
  jsx,
  divider,
}: {
  variant: Variant;
  size: "default" | "sm" | "xs" | "2xs" | "lg";
  jsx: string;
  divider?: boolean;
}) {
  const [unpressed, setUnpressed] = useState(false);
  const [pressed, setPressed] = useState(true);
  return (
    <Row label={variant} jsx={jsx} divider={divider}>
      <ToggleIcon
        variant={variant}
        size={size}
        pressed={unpressed}
        onPressedChange={setUnpressed}
        unpressedIcon={<Sun />}
        pressedIcon={<Moon />}
        aria-label="Toggle theme — unpressed"
      />
      <ToggleIcon
        variant={variant}
        size={size}
        pressed={pressed}
        onPressedChange={setPressed}
        unpressedIcon={<Sun />}
        pressedIcon={<Moon />}
        aria-label="Toggle theme — pressed"
      />
      <ToggleIcon
        variant={variant}
        size={size}
        disabled
        unpressedIcon={<Sun />}
        pressedIcon={<Moon />}
        aria-label="Toggle theme — disabled"
      />
      <ToggleIcon
        variant={variant}
        size={size}
        defaultPressed
        disabled
        unpressedIcon={<Sun />}
        pressedIcon={<Moon />}
        aria-label="Toggle theme — disabled pressed"
      />
    </Row>
  );
}

export default preview;
