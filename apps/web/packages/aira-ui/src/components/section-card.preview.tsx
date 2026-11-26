import { Fragment, useState, type ReactNode } from "react";
import { BarChart3, Check, Copy, FolderOpen, Server, TrendingUp, Users } from "lucide-react";
import { CodeBlock } from "../components/code-block";
import { SectionCard } from "../components/section-card";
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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-2 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-3 items-start flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

/** Placeholder visual pra simular chart sem trazer recharts pro DS bundle. */
function ChartPlaceholder({ height = 96 }: { height?: number }) {
  return (
    <div
      style={{ height }}
      className="rounded bg-gradient-to-r from-muted/40 via-muted/20 to-muted/40 flex items-center justify-center text-[10px] font-mono text-muted-foreground"
    >
      chart placeholder
    </div>
  );
}

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row
        label="default"
        jsx={`<SectionCard title="..." icon={Icon}>{chart}</SectionCard>`}
        divider
      >
        <div className="w-[280px]">
          <SectionCard title="MRR" icon={TrendingUp}>
            <ChartPlaceholder />
          </SectionCard>
        </div>
      </Row>
      <Row
        label="grid 3 cols"
        jsx={`<div className="grid grid-cols-3 gap-3"><SectionCard ... /></div>`}
      >
        <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SectionCard title="MRR" icon={TrendingUp}>
            <ChartPlaceholder height={64} />
          </SectionCard>
          <SectionCard title="Custo IA" icon={BarChart3}>
            <ChartPlaceholder height={64} />
          </SectionCard>
          <SectionCard title="Infra" icon={Server}>
            <ChartPlaceholder height={64} />
          </SectionCard>
        </div>
      </Row>
      <Row
        label="stack"
        jsx={`<SectionCard variant="stack" title="..." icon={Icon} meta="...">{blocks}</SectionCard>`}
        divider
      >
        {/* A forma de empilhar: o que entra já tem moldura, e o miolo sem
            padding é o que faz os blocos encostarem na borda do card em vez de
            virarem caixa dentro de caixa. */}
        <div className="w-[420px]">
          <SectionCard
            variant="stack"
            title="setor-financeiro"
            icon={FolderOpen}
            meta="3 documentos"
          >
            <CodeBlock
              frame="plain"
              collapsible
              defaultOpen={false}
              title="estrutura-e-regulacao"
              meta="92 linhas"
              language="markdown"
              value={"# Estrutura e regulação · PIX, Open Finance, BaaS, Drex."}
              className="border-b border-border"
            />
            <CodeBlock
              frame="plain"
              collapsible
              defaultOpen={false}
              title="tendencias-economicas"
              meta="64 linhas"
              language="markdown"
              value={"# Tendências econômicas · juros, muro de vencimentos."}
              className="border-b border-border"
            />
            <CodeBlock
              frame="plain"
              collapsible
              defaultOpen={false}
              title="comportamento-pme"
              meta="41 linhas"
              language="markdown"
              value={"# Comportamento PME · dores em Telecom, Finanças e Seguros."}
            />
          </SectionCard>
        </div>
      </Row>
      <Row
        label="com conteúdo livre"
        jsx={`<SectionCard title="Usuários" icon={Users}>{list}</SectionCard>`}
      >
        <div className="w-[280px]">
          <SectionCard title="Top usuários" icon={Users}>
            <ul className="flex flex-col gap-2 text-xs">
              <li className="flex justify-between">
                <span className="text-foreground">João Lima</span>
                <span className="tabular-nums text-muted-foreground">142 sessões</span>
              </li>
              <li className="flex justify-between">
                <span className="text-foreground">Maria Souza</span>
                <span className="tabular-nums text-muted-foreground">98 sessões</span>
              </li>
              <li className="flex justify-between">
                <span className="text-foreground">Pedro Alves</span>
                <span className="tabular-nums text-muted-foreground">76 sessões</span>
              </li>
            </ul>
          </SectionCard>
        </div>
      </Row>
    </div>
  );
};

export default preview;
