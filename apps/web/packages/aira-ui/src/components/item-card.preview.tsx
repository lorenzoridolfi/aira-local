import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Avatar, AvatarFallback } from "../components/avatar";
import { ItemCard } from "../components/item-card";
import type { CatalogPreview } from "../lib/catalog-meta";

const variants = ["default", "compact", "solid"] as const;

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

function MediaAvatar({ size }: { size: "sm" | "md" }) {
  return (
    <Avatar className={size === "sm" ? "size-6 shrink-0" : "size-8 shrink-0"}>
      <AvatarFallback className={size === "sm" ? "text-[9px]" : "text-[10px]"}>
        JL
      </AvatarFallback>
    </Avatar>
  );
}

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row
        label="default"
        jsx={`<ItemCard media={<Avatar/>} title="..." subtitle="..." meta="..." />`}
        divider
      >
        <div className="w-[180px]">
          <ItemCard
            media={<MediaAvatar size="md" />}
            title="João Lima"
            subtitle="Designer"
            meta="42 · Classe B"
            onClick={() => {}}
          />
        </div>
        <div className="w-[180px]">
          <ItemCard
            media={<MediaAvatar size="md" />}
            title="Selected"
            subtitle="Designer"
            meta="42 · Classe B"
            selected
            onClick={() => {}}
          />
        </div>
        <div className="w-[180px]">
          <ItemCard
            media={<MediaAvatar size="md" />}
            title="Com checkbox"
            subtitle="Designer"
            onCheckedChange={() => {}}
            onClick={() => {}}
          />
        </div>
      </Row>
      <Row
        label="compact"
        jsx={`<ItemCard variant="compact" media={<Avatar/>} title="..." subtitle="..." />`}
        divider
      >
        <div className="w-[200px]">
          <ItemCard
            variant="compact"
            media={<MediaAvatar size="sm" />}
            title="João Lima"
            subtitle="Designer · SP"
            onClick={() => {}}
          />
        </div>
        <div className="w-[200px]">
          <ItemCard
            variant="compact"
            media={<MediaAvatar size="sm" />}
            title="Active"
            subtitle="Designer · SP"
            selected
            onClick={() => {}}
          />
        </div>
      </Row>
      <Row
        label="solid"
        jsx={`<ItemCard variant="solid" media={<Avatar/>} title="..." subtitle="..." />`}
      >
        <div className="w-[180px]">
          <ItemCard
            variant="solid"
            media={<MediaAvatar size="md" />}
            title="João Lima"
            subtitle="Designer"
            meta="42 · Classe B"
            onClick={() => {}}
          />
        </div>
        <div className="w-[180px]">
          <ItemCard
            variant="solid"
            media={<MediaAvatar size="md" />}
            title="Read-only"
            subtitle="Designer"
            meta="42 · Classe B"
          />
        </div>
      </Row>
    </div>
  );
};

export default preview;
