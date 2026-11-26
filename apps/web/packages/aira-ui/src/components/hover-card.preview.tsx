import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Avatar, AvatarFallback } from "../components/avatar";
import { Button } from "../components/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../components/hover-card";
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
}: {
  label: string;
  jsx: string;
  children: ReactNode;
}) {
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className="flex gap-3 items-center flex-wrap">{children}</div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
    <Row
      label="default"
      jsx={`<HoverCard><HoverCardTrigger>@username</HoverCardTrigger><HoverCardContent>conteúdo</HoverCardContent></HoverCard>`}
    >
      <HoverCard>
        <HoverCardTrigger asChild>
          <Button variant="link">@username</Button>
        </HoverCardTrigger>
        <HoverCardContent>
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Avatar className="size-10">
                <AvatarFallback>MS</AvatarFallback>
              </Avatar>
              <div className="flex flex-col">
                <p className="text-sm font-medium">Maria Silva</p>
                <p className="text-caption text-muted-foreground">@username</p>
              </div>
            </div>
            <p className="text-caption text-muted-foreground">
              Designer no time de produto desde jan/2024.
            </p>
          </div>
        </HoverCardContent>
      </HoverCard>
    </Row>
  </div>
);

export default preview;
