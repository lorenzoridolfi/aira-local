import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import {
  Blockquote,
  InlineCode,
  Lead,
  List,
  Muted,
  Paragraph,
} from "../components/typography";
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
        className={`flex flex-col gap-1 ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-2xl">
    <Row label="lead" jsx={`<Lead>conteúdo</Lead>`} divider>
      <Lead>Texto introdutório, geralmente abaixo do title.</Lead>
    </Row>
    <Row label="paragraph" jsx={`<Paragraph>conteúdo</Paragraph>`} divider>
      <Paragraph>
        Texto padrão de body em <InlineCode>Inter</InlineCode> 16px, line-height 1.6. Usado para qualquer parágrafo de conteúdo.
      </Paragraph>
    </Row>
    <Row label="blockquote" jsx={`<Blockquote>conteúdo</Blockquote>`} divider>
      <Blockquote>Citação destacada com border-left primary/30.</Blockquote>
    </Row>
    <Row label="inline-code" jsx={`<InlineCode>conteúdo</InlineCode>`} divider>
      <span>
        Use <InlineCode>InlineCode</InlineCode> para trechos curtos de código inline.
      </span>
    </Row>
    <Row label="list" jsx={`<List><li>item</li></List>`} divider>
      <List>
        <li>Item de lista 1</li>
        <li>Item de lista 2</li>
        <li>Item de lista 3</li>
      </List>
    </Row>
    <Row label="muted" jsx={`<Muted>conteúdo</Muted>`}>
      <Muted>Texto auxiliar em muted-foreground.</Muted>
    </Row>
  </div>
);

export default preview;
