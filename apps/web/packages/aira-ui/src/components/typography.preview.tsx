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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-1 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex flex-col gap-3 ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
    <Row
      label="Paragraph"
      jsx={`<Paragraph>text</Paragraph>`}
      divider
    >
      <Paragraph>
        The quick brown fox jumps over the lazy dog. Body copy with relaxed
        leading and natural spacing between paragraphs.
      </Paragraph>
    </Row>
    <Row label="Lead" jsx={`<Lead>text</Lead>`} divider>
      <Lead>
        A larger introductory paragraph that signals primary content below.
      </Lead>
    </Row>
    <Row label="Blockquote" jsx={`<Blockquote>text</Blockquote>`} divider>
      <Blockquote>
        Design is not just what it looks like and feels like. Design is how it
        works.
      </Blockquote>
    </Row>
    <Row
      label="InlineCode"
      jsx={`<InlineCode>text</InlineCode>`}
      divider
    >
      <p className="text-sm">
        Run <InlineCode>pnpm install</InlineCode> to install dependencies.
      </p>
    </Row>
    <Row label="List" jsx={`<List><li>text</li></List>`} divider>
      <List>
        <li>first item in the list</li>
        <li>second item in the list</li>
        <li>third item in the list</li>
      </List>
    </Row>
    <Row label="Muted" jsx={`<Muted>text</Muted>`}>
      <Muted>Secondary helper copy with reduced emphasis.</Muted>
    </Row>
  </div>
);

export default preview;
