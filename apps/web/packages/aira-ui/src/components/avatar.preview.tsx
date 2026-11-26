import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "../components/avatar";
import type { CatalogPreview } from "../lib/catalog-meta";

const sizes = [
  { label: "sm", className: "size-6", jsx: `<Avatar className="size-6">conteúdo</Avatar>` },
  { label: "md", className: "size-10", jsx: `<Avatar>conteúdo</Avatar>` },
  { label: "lg", className: "size-12", jsx: `<Avatar className="size-12">conteúdo</Avatar>` },
] as const;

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
        className={`flex gap-3 items-center flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
    {sizes.map((s, i) => (
      <Row
        key={s.label}
        label={s.label}
        jsx={s.jsx}
        divider={i < sizes.length - 1}
      >
        <Avatar className={s.className}>
          <AvatarImage src="https://github.com/shadcn.png" alt="User" />
          <AvatarFallback>CN</AvatarFallback>
        </Avatar>
        <Avatar className={s.className}>
          <AvatarImage src="/broken.png" alt="User" />
          <AvatarFallback>AB</AvatarFallback>
        </Avatar>
        <Avatar className={s.className}>
          <AvatarFallback>XL</AvatarFallback>
        </Avatar>
      </Row>
    ))}
  </div>
);

export default preview;
