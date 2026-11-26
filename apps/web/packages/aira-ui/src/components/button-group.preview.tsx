import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "./button";
import { ButtonGroup } from "./button-group";
import type { CatalogPreview } from "../lib/catalog-meta";

/* button-group.tsx NÃO tem variants próprias — é um container que usa
   selectors CSS pra remover borders/radius dos filhos. Aplicamos versão
   simplificada (Grupo C do spec): 1 demo com CopyVariantButton no header.
   Eixo X mostra a variação típica (variants do Button filho). */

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

const jsxOutline = `<ButtonGroup>
  <Button variant="outline">Left</Button>
  <Button variant="outline">Center</Button>
  <Button variant="outline">Right</Button>
</ButtonGroup>`;

const jsxDefault = `<ButtonGroup>
  <Button>Left</Button>
  <Button>Center</Button>
  <Button>Right</Button>
</ButtonGroup>`;

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "md") as "md" | "sm" | "xs" | "lg" | "default";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      <Row label="outline" jsx={jsxOutline} divider>
        <ButtonGroup>
          <Button variant="outline" size={s}>Left</Button>
          <Button variant="outline" size={s}>Center</Button>
          <Button variant="outline" size={s}>Right</Button>
        </ButtonGroup>
      </Row>
      <Row label="default" jsx={jsxDefault}>
        <ButtonGroup>
          <Button size={s}>Left</Button>
          <Button size={s}>Center</Button>
          <Button size={s}>Right</Button>
        </ButtonGroup>
      </Row>
    </div>
  );
};

export default preview;
