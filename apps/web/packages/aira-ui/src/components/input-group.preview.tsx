import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy, Search } from "lucide-react";
import { Input } from "../components/input";
import {
  InputGroup,
  InputGroupPrefix,
  InputGroupSuffix,
} from "../components/input-group";
import type { CatalogPreview } from "../lib/catalog-meta";

/** Botão pequeno de copy ao lado do label da variante.
 *  Copia o JSX canônico — destinado a consumo por LLMs/devs. */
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
  // Sem variants/sizes — InputGroup é wrapper estrutural. Eixo X = states do field.
  const jsx =
    `<InputGroup><InputGroupPrefix>icon</InputGroupPrefix><Input /></InputGroup>`;
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full max-w-2xl">
      <Row label="default" jsx={jsx}>
        <InputGroup className="max-w-xs">
          <InputGroupPrefix>
            <Search />
          </InputGroupPrefix>
          <Input placeholder="default" />
        </InputGroup>
        <InputGroup className="max-w-xs ring-[3px] ring-ring/50 border-ring">
          <InputGroupPrefix>
            <Search />
          </InputGroupPrefix>
          <Input placeholder="focus" />
        </InputGroup>
        <InputGroup className="max-w-xs border-destructive ring-destructive/20">
          <InputGroupPrefix>
            <Search />
          </InputGroupPrefix>
          <Input aria-invalid="true" placeholder="error" />
          <InputGroupSuffix>!</InputGroupSuffix>
        </InputGroup>
        <InputGroup className="max-w-xs opacity-50 pointer-events-none">
          <InputGroupPrefix>
            <Search />
          </InputGroupPrefix>
          <Input disabled placeholder="disabled" />
        </InputGroup>
      </Row>
    </div>
  );
};

export default preview;
