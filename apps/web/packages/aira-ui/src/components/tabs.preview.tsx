import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "./tabs";
import type { CatalogPreview } from "../lib/catalog-meta";

type TabsSize = "xs" | "sm" | "md";
type TabsVariant = "ghost" | "tray" | "outline" | "underline" | "text";

const variants = ["ghost", "tray", "outline", "underline", "text"] as const;

const hoverClass: Record<TabsVariant, string> = {
  ghost: "bg-accent/12 text-foreground",
  tray: "bg-accent/12 text-foreground dark:bg-accent/10",
  outline: "bg-accent/12 text-foreground",
  underline: "bg-accent/10 text-accent-foreground",
  text: "bg-accent/10 text-secondary-foreground",
};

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

const jsxByVariant = (v: TabsVariant) =>
  `<Tabs defaultValue="a" className="w-fit">
  <TabsList variant="${v}">
    <TabsTrigger value="a">Tab A</TabsTrigger>
    <TabsTrigger value="b">Tab B</TabsTrigger>
  </TabsList>
</Tabs>`;

/* ─────────────────── Actions mode (default) ───────────────────
   1 Tabs interativo por variant, com 3 abas e TabsContent visível. */

function ActionsMode({ size }: { size: TabsSize }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => (
        <Row
          key={v}
          label={v}
          jsx={jsxByVariant(v)}
          divider={i < variants.length - 1}
        >
          <Tabs defaultValue="a" className="w-fit">
            <TabsList variant={v} size={size}>
              <TabsTrigger value="a">Tab A</TabsTrigger>
              <TabsTrigger value="b">Tab B</TabsTrigger>
              <TabsTrigger value="c">Tab C</TabsTrigger>
            </TabsList>
          </Tabs>
        </Row>
      ))}
    </div>
  );
}

/* ─────────────────── Variants mode ───────────────────
   Matriz: cada row = variant, cada coluna = state. */

function VariantsMode({ size }: { size: TabsSize }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => (
        <Row
          key={v}
          label={v}
          jsx={jsxByVariant(v)}
          divider={i < variants.length - 1}
        >
          {/* default — sem aba ativa pra mostrar o idle puro */}
          <Tabs defaultValue="__none" className="w-fit">
            <TabsList variant={v} size={size}>
              <TabsTrigger value="default">default</TabsTrigger>
            </TabsList>
          </Tabs>

          {/* hover — simulado via className override no trigger */}
          <Tabs defaultValue="__none" className="w-fit">
            <TabsList variant={v} size={size}>
              <TabsTrigger value="hover" className={hoverClass[v]}>
                hover
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {/* active — aba selecionada */}
          <Tabs defaultValue="active" className="w-fit">
            <TabsList variant={v} size={size}>
              <TabsTrigger value="active">active</TabsTrigger>
            </TabsList>
          </Tabs>

          {/* disabled */}
          <Tabs defaultValue="__none" className="w-fit">
            <TabsList variant={v} size={size}>
              <TabsTrigger value="disabled" disabled>
                disabled
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </Row>
      ))}
    </div>
  );
}

const preview: CatalogPreview = ({ size, mode }) => {
  const s = (size ?? "md") as TabsSize;
  const m = (mode ?? "Actions").toLowerCase();
  if (m === "variants") return <VariantsMode size={s} />;
  return <ActionsMode size={s} />;
};

export default preview;
