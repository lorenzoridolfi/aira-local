import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../components/accordion";
import type { CatalogPreview } from "../lib/catalog-meta";

const variants = ["default", "card", "card-muted"] as const;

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
        className={`flex flex-col gap-2 ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "md") as "xs" | "sm" | "md" | "lg";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      {variants.map((v, i) => (
        <Row
          key={v}
          label={v}
          jsx={`<AccordionItem variant="${v}">…</AccordionItem>`}
          divider={i < variants.length - 1}
        >
          <Accordion
            type="single"
            collapsible
            size={s}
            spacing={v === "default" ? "stacked" : "loose"}
            defaultValue={`${v}-1`}
            className="w-full max-w-md"
          >
            <AccordionItem value={`${v}-1`} variant={v}>
              <AccordionTrigger>pergunta de exemplo</AccordionTrigger>
              <AccordionContent>
                conteúdo expansível com texto curto.
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value={`${v}-2`} variant={v}>
              <AccordionTrigger>segunda pergunta</AccordionTrigger>
              <AccordionContent>outro bloco de conteúdo.</AccordionContent>
            </AccordionItem>
          </Accordion>
        </Row>
      ))}
    </div>
  );
};

export default preview;
