import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Textarea } from "../components/textarea";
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
      <span className="flex items-start gap-1.5 justify-self-end self-start text-tiny font-mono text-muted-foreground pr-2 pt-1">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex flex-col gap-3 w-full ${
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
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-md">
      <Row label="default" jsx={`<Textarea placeholder="..." />`} divider>
        <Textarea placeholder="escreva algo..." />
      </Row>
      <Row label="focus" jsx={`<Textarea />`} divider>
        <Textarea
          placeholder="focus"
          className="border-ring ring-[3px] ring-ring/50"
        />
      </Row>
      <Row label="filled" jsx={`<Textarea defaultValue="..." />`} divider>
        <Textarea defaultValue={"conteúdo multilinha\ncom mais de uma linha"} />
      </Row>
      {/* O teto agindo: 14 linhas de conteúdo, 10 visíveis e o resto por
          scroll interno. É o que separa este componente de um textarea que
          cresce sem fim e empurra o rodapé do form para fora da dobra. */}
      <Row label="scroll" jsx={`<Textarea defaultValue={muitasLinhas} />`} divider>
        <Textarea
          defaultValue={Array.from({ length: 14 }, (_, i) => `linha ${i + 1}`).join("\n")}
        />
      </Row>
      <Row label="invalid" jsx={`<Textarea aria-invalid="true" />`} divider>
        <Textarea aria-invalid="true" placeholder="campo inválido" />
      </Row>
      <Row label="disabled" jsx={`<Textarea disabled />`}>
        <Textarea disabled placeholder="disabled" />
      </Row>
    </div>
  );
};

export default preview;
