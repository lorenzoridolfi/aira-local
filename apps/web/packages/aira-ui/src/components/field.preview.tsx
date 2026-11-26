import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Input } from "../components/input";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "../components/field";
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
        className={`flex gap-4 items-start flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => {
  // Field é wrapper estrutural sem variants. Eixo X = states do field.
  const jsx =
    `<Field><FieldLabel>label</FieldLabel><Input /><FieldDescription>hint</FieldDescription></Field>`;
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row label="default" jsx={jsx}>
        <Field className="w-44">
          <FieldLabel htmlFor="f-default">default</FieldLabel>
          <Input id="f-default" placeholder="placeholder" />
          <FieldDescription>hint opcional</FieldDescription>
        </Field>
        <Field className="w-44">
          <FieldLabel htmlFor="f-focus">focus</FieldLabel>
          <Input
            id="f-focus"
            placeholder="focused"
            className="ring-[3px] ring-ring/50 border-ring"
          />
          <FieldDescription>hint opcional</FieldDescription>
        </Field>
        <Field className="w-44">
          <FieldLabel htmlFor="f-error">error</FieldLabel>
          <Input id="f-error" aria-invalid="true" defaultValue="" />
          <FieldError>campo obrigatório</FieldError>
        </Field>
        <Field className="w-44">
          <FieldLabel htmlFor="f-disabled">disabled</FieldLabel>
          <Input id="f-disabled" disabled placeholder="disabled" />
          <FieldDescription>hint opcional</FieldDescription>
        </Field>
      </Row>
    </div>
  );
};

export default preview;
