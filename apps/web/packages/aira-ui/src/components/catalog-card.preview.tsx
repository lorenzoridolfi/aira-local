import { Fragment, useState, type ReactNode } from "react";
import { Blocks, Check, Copy, FileText, LayoutTemplate, ScrollText } from "lucide-react";
import { Chip } from "./chip";
import {
  CatalogCard,
  CatalogCount,
  CatalogCountSeparator,
  CatalogCreateCard,
  CatalogGrid,
} from "./catalog-card";
import type { CatalogPreview } from "../lib/catalog-meta";

/** Botão pequeno de copy ao lado do label da linha.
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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-2 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className={`min-w-0 ${divider ? "border-b border-border/60 pb-4" : ""}`}>{children}</div>
    </Fragment>
  );
}

const CARD_JSX = `<CatalogCard icon={<LayoutTemplate />} name="..." description="..." footer={<CatalogCount icon={Blocks} n={12} singular="componente" plural="componentes" />} onClick={...} />`;

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-4xl">
      <Row label="grid" jsx={`<CatalogGrid><CatalogCreateCard>create</CatalogCreateCard>${CARD_JSX}</CatalogGrid>`} divider>
        <CatalogGrid>
          <CatalogCreateCard onClick={() => {}}>create</CatalogCreateCard>
          <CatalogCard
            icon={<LayoutTemplate />}
            name="default"
            description="Veredito, plano de ação e riscos, com a matriz que ordena as oportunidades."
            footer={
              <>
                <CatalogCount icon={ScrollText} n={3} singular="aba" plural="abas" />
                <CatalogCountSeparator />
                <CatalogCount icon={Blocks} n={12} singular="componente" plural="componentes" />
              </>
            }
            onClick={() => {}}
          />
          <CatalogCard
            icon={<LayoutTemplate />}
            name="hover"
            className="border-primary/50 bg-accent/10"
            description="A pele do hover: traço primary/50 e fundo accent/10."
            footer={<CatalogCount icon={Blocks} n={1} singular="componente" plural="componentes" />}
            onClick={() => {}}
          />
        </CatalogGrid>
      </Row>
      <Row label="aside" jsx={`<CatalogCard aside={<Chip variant="outline" size="xs">em uso</Chip>} label="..., em uso" ... />`}>
        <CatalogGrid>
          <CatalogCard
            icon={<FileText />}
            name="aside"
            label="aside, em uso"
            aside={
              <Chip variant="outline" size="xs">
                em uso
              </Chip>
            }
            description="O chip à direita do nome, e o nome acessível dizendo o que o chip diz."
            footer={<CatalogCount icon={FileText} n={2} singular="documento" plural="documentos" />}
            onClick={() => {}}
          />
        </CatalogGrid>
      </Row>
    </div>
  );
};

export default preview;
