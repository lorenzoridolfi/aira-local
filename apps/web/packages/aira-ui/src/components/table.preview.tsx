import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Badge } from "../components/badge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/table";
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
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-2 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-3 items-start ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => {
  // Table é estrutural — sem variants. 1 demo cobrindo header/body/caption.
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row
        label="default"
        jsx={`<Table><TableHeader>…</TableHeader><TableBody>…</TableBody></Table>`}
      >
        <Table>
          <TableCaption>pessoas no time</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>nome</TableHead>
              <TableHead>cargo</TableHead>
              <TableHead className="text-right">status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>maria silva</TableCell>
              <TableCell>designer</TableCell>
              <TableCell className="text-right">
                <Badge>ativo</Badge>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>joão pereira</TableCell>
              <TableCell>eng. frontend</TableCell>
              <TableCell className="text-right">
                <Badge variant="secondary">pendente</Badge>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>ana costa</TableCell>
              <TableCell>pm</TableCell>
              <TableCell className="text-right">
                <Badge>ativo</Badge>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Row>
    </div>
  );
};

export default preview;
