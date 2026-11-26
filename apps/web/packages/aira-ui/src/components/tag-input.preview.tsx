import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { TagInput } from "../components/tag-input";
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

const rows = ["default", "focus", "error", "disabled"] as const;

const preview: CatalogPreview = () => {
  // TagInput não tem variants/sizes — eixo Y = states do field.
  const [tagsDefault, setTagsDefault] = useState<string[]>(["design", "system"]);
  const [tagsFocus, setTagsFocus] = useState<string[]>(["focused"]);
  const [tagsError, setTagsError] = useState<string[]>(["valid", "no-spaces", "bad value"]);
  const [tagsDisabled, setTagsDisabled] = useState<string[]>(["readonly"]);

  const renderInput = (state: typeof rows[number]) => {
    switch (state) {
      case "default":
        return (
          <TagInput
            value={tagsDefault}
            onChange={setTagsDefault}
            placeholder="exemplo@cliente.com.br"
          />
        );
      case "focus":
        return (
          <div className="rounded-md ring-[3px] ring-ring/50 w-fit">
            <TagInput
              value={tagsFocus}
              onChange={setTagsFocus}
              placeholder="exemplo@cliente.com.br"
              className="border-ring"
            />
          </div>
        );
      case "error":
        return (
          <TagInput
            value={tagsError}
            onChange={setTagsError}
            placeholder="exemplo@cliente.com.br"
            validate={(t) => !t.includes(" ")}
            className="border-destructive"
          />
        );
      case "disabled":
        return (
          <TagInput
            value={tagsDisabled}
            onChange={setTagsDisabled}
            placeholder="exemplo@cliente.com.br"
            disabled
          />
        );
    }
  };

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full max-w-3xl">
      {rows.map((state, i) => (
        <Row
          key={state}
          label={state}
          jsx={`<TagInput value={tags} onChange={setTags} />`}
          divider={i < rows.length - 1}
        >
          {renderInput(state)}
        </Row>
      ))}
    </div>
  );
};

export default preview;
