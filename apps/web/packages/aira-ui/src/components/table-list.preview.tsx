import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/table";
import { TableList, TableListRow } from "../components/table-list";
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

const rows = [
  {
    id: "alpha",
    name: "alpha project",
    status: "active",
    detail: "owner: franklin · created 2 days ago",
  },
  {
    id: "beta",
    name: "beta project",
    status: "paused",
    detail: "owner: vinicius · created last week",
  },
];

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
    <Row
      label="default"
      jsx={`<TableList columnCount={2}><TableBody>{rows.map(r => <TableListRow value={r.id} detail={...}>...</TableListRow>)}</TableBody></TableList>`}
      divider
    >
      <TableList columnCount={2} className="w-full max-w-xl">
        <TableHeader>
          <TableRow>
            <TableHead className="w-8" />
            <TableHead>name</TableHead>
            <TableHead>status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableListRow
              key={r.id}
              value={r.id}
              detail={
                <p className="text-sm text-muted-foreground">{r.detail}</p>
              }
            >
              <TableCell>{r.name}</TableCell>
              <TableCell className="text-muted-foreground">
                {r.status}
              </TableCell>
            </TableListRow>
          ))}
        </TableBody>
      </TableList>
    </Row>
    <Row
      label="disabled"
      jsx={`<TableListRow value="..." disabled>...</TableListRow>`}
      divider
    >
      <TableList columnCount={2} className="w-full max-w-xl">
        <TableHeader>
          <TableRow>
            <TableHead className="w-8" />
            <TableHead>name</TableHead>
            <TableHead>status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableListRow
            value="gamma"
            detail={<p className="text-sm text-muted-foreground">não expande</p>}
          >
            <TableCell>gamma project</TableCell>
            <TableCell className="text-muted-foreground">active</TableCell>
          </TableListRow>
          <TableListRow
            value="delta"
            disabled
            detail={<p className="text-sm text-muted-foreground">não expande</p>}
          >
            <TableCell>delta project</TableCell>
            <TableCell className="text-muted-foreground">inativo</TableCell>
          </TableListRow>
        </TableBody>
      </TableList>
    </Row>
    <Row
      label="expandable={false}"
      jsx={`<TableList columnCount={2} expandable={false}>...</TableList>`}
    >
      <TableList columnCount={2} expandable={false} className="w-full max-w-xl">
        <TableHeader>
          <TableRow>
            <TableHead>name</TableHead>
            <TableHead>status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableListRow key={r.id} value={r.id}>
              <TableCell>{r.name}</TableCell>
              <TableCell className="text-muted-foreground">{r.status}</TableCell>
            </TableListRow>
          ))}
        </TableBody>
      </TableList>
    </Row>
  </div>
);

export default preview;
