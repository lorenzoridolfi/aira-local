import { Fragment, useState, type ReactNode } from "react";
import { Check, CodeXml, Copy, Eye } from "lucide-react";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion";
import { CodeBlock, CodeBlockCopyButton, CodeSurface } from "./code-block";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group";
import type { CatalogPreview } from "../lib/catalog-meta";

const SOURCE = `name: crisis-committee
type: recipe
roles:
  - id: panelist
    archetype: expert
    min: 3
    max: 6
phases:
  - id: "0"
    name: Enquadramento do cenário
    primitive: frame-challenge`;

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
      className="inline-flex size-4 items-center justify-center rounded text-muted-foreground/60 outline-none transition-colors hover:bg-accent/20 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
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
      <span className="flex items-center gap-1.5 self-start justify-self-end pt-1 pr-2 font-mono text-tiny text-muted-foreground">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className={divider ? "border-b border-border/60 pb-4" : undefined}>{children}</div>
    </Fragment>
  );
}

function EditableDemo() {
  const [saved, setSaved] = useState(SOURCE);
  return (
    <div className="grid gap-1.5">
      <CodeBlock
        title="recipe.yaml"
        language="yaml"
        value={saved}
        onCommit={setSaved}
        highlight={[4, 7]}
      />
      <p className="text-tiny text-muted-foreground">
        {saved.split("\n").length} linhas guardadas — o texto chega 400 ms depois da última tecla.
      </p>
    </div>
  );
}

/** O par Preview ⇄ Código no MESMO bloco: o alternador vive nas `actions` do
    cabeçalho, ao lado do copiar, e `children` troca só o miolo. */
function ToolbarDemo() {
  const [view, setView] = useState("code");
  return (
    <CodeBlock
      title="recipe.yaml"
      meta="10 linhas"
      language="yaml"
      value={SOURCE}
      maxHeight={140}
      copyable={false}
      actions={
        <>
        <CodeBlockCopyButton value={SOURCE} />
        <ToggleGroup
          type="single"
          variant="outline"
          size="xs"
          aria-label="Modo de visualização"
          value={view}
          onValueChange={(v) => v && setView(v)}
        >
          <ToggleGroupItem value="preview" aria-label="Preview">
            <Eye />
          </ToggleGroupItem>
          <ToggleGroupItem value="code" aria-label="Código">
            <CodeXml />
          </ToggleGroupItem>
        </ToggleGroup>
        </>
      }
    >
      {view === "preview" ? (
        <div className="p-4 text-xs text-muted-foreground">
          O miolo é seu — aqui entraria o markdown renderizado.
        </div>
      ) : undefined}
    </CodeBlock>
  );
}

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] w-full items-center gap-x-4 gap-y-4">
      <Row
        label="read-only"
        jsx={`<CodeBlock title="recipe.yaml" language="yaml" value={source} />`}
        divider
      >
        <CodeBlock title="recipe.yaml" language="yaml" value={SOURCE} maxHeight={140} />
      </Row>

      <Row
        label="annotated"
        jsx={`<CodeBlock title="recipe.yaml" badge="front matter" meta="10 linhas" language="yaml" value={source} highlight={[4, 7]} />`}
        divider
      >
        <CodeBlock
          title="recipe.yaml"
          badge="front matter"
          meta="10 linhas · usado por 4 squads"
          language="yaml"
          value={SOURCE}
          highlight={[4, 7]}
          maxHeight={140}
        />
      </Row>

      <Row
        label="editable"
        jsx={`<CodeBlock title="recipe.yaml" language="yaml" value={source} onCommit={save} />`}
        divider
      >
        <EditableDemo />
      </Row>

      <Row
        label="toolbar"
        jsx={`<CodeBlock title="recipe.yaml" value={source} actions={<ToggleGroup … />}>{body}</CodeBlock>`}
        divider
      >
        <ToolbarDemo />
      </Row>

      <Row
        label="collapsible"
        jsx={`<CodeBlock title="recipe.yaml" language="yaml" value={source} collapsible defaultOpen={false} />`}
        divider
      >
        <CodeBlock
          title="recipe.yaml"
          meta="10 linhas"
          language="yaml"
          value={SOURCE}
          collapsible
          defaultOpen={false}
        />
      </Row>

      <Row
        label="in accordion"
        jsx={`<AccordionContent className="p-0">\n  <CodeSurface language="yaml" value={source} size="sm" />\n</AccordionContent>`}
      >
        <Accordion type="single" collapsible size="sm" defaultValue="recipe">
          <AccordionItem value="recipe" variant="card">
            <AccordionTrigger className="font-mono">recipe.yaml</AccordionTrigger>
            <AccordionContent className="p-0">
              <CodeSurface
                language="yaml"
                value={SOURCE}
                size="sm"
                maxHeight={140}
                label="Código de recipe.yaml"
              />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </Row>
    </div>
  );
};

export default preview;
