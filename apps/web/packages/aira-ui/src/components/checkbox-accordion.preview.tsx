import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { CheckboxAccordion } from "../components/checkbox-accordion";
import type { CatalogPreview } from "../lib/catalog-meta";

const variants = ["default", "card", "card-muted"] as const;

const items = [
  {
    id: "a",
    label: "permissões avançadas",
    fields: ["read", "write", "delete", "admin"],
  },
  {
    id: "b",
    label: "notificações por email",
    fields: ["weekly digest", "security alerts", "product updates"],
  },
];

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
      <span className="flex items-start gap-1.5 justify-self-end self-start text-tiny font-mono text-muted-foreground pr-2 pt-1">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex flex-col gap-2 w-full ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = ({ size }) => {
  const s = (size ?? "md") as "xs" | "sm" | "md" | "lg";
  const [checked, setChecked] = useState<string[]>(["a"]);
  const toggle = (id: string, c: boolean) =>
    setChecked((prev) => (c ? [...prev, id] : prev.filter((x) => x !== id)));

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-md">
      {variants.map((v, i) => (
        <Row
          key={v}
          label={v}
          jsx={`<CheckboxAccordion variant="${v}" items={items} />`}
          divider={i < variants.length - 1}
        >
          <CheckboxAccordion
            items={items}
            variant={v}
            size={s}
            checkedIds={checked}
            onCheckedChange={toggle}
          />
        </Row>
      ))}
    </div>
  );
};

export default preview;
