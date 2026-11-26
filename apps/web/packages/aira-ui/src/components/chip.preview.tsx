import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy, MoreVertical, Sparkles } from "lucide-react";
import { Chip, ChipActionButton } from "../components/chip";
import type { CatalogPreview } from "../lib/catalog-meta";

const variants = ["default", "outline", "muted"] as const;

const hoverClass: Record<typeof variants[number], string> = {
  default: "bg-secondary/20",
  outline: "bg-accent/10 dark:bg-accent/20",
  muted: "bg-muted/80",
};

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

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "sm") as "xs" | "sm" | "md";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => (
        <Row
          key={v}
          label={v}
          jsx={`<Chip variant="${v}">tag</Chip>`}
          divider={i < variants.length - 1}
        >
          <Chip variant={v} size={s}>default</Chip>
          <Chip variant={v} size={s} className={hoverClass[v]}>hover</Chip>
          <Chip variant={v} size={s} action="copy" onAction={() => {}}>copy</Chip>
          <Chip variant={v} size={s} action="remove" onAction={() => {}}>remove</Chip>
          {/* `revealAction`: em repouso abraça o texto; no hover ou no foco
              acende e se expande para a direita mostrando o X. */}
          <Chip variant={v} size={s} action="remove" revealAction onAction={() => {}}>reveal</Chip>
          {/* `custom`: o `actionSlot` no lugar do X, revelado como ele. */}
          <Chip variant={v} size={s} action="custom" revealAction actionSlot={<ChipActionButton label="More"><MoreVertical aria-hidden="true" /></ChipActionButton>}>custom</Chip>
          <Chip variant={v} size={s} icon={<Sparkles />}>icon</Chip>
        </Row>
      ))}
    </div>
  );
};

export default preview;
