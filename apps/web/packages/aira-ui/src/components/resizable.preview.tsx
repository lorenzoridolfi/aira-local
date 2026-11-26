import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../components/resizable";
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

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
    <Row
      label="horizontal"
      jsx={`<ResizablePanelGroup direction="horizontal"><ResizablePanel>one</ResizablePanel><ResizableHandle /><ResizablePanel>two</ResizablePanel></ResizablePanelGroup>`}
      divider
    >
      <ResizablePanelGroup
        direction="horizontal"
        className="min-h-[160px] w-full max-w-md rounded-lg border"
      >
        <ResizablePanel defaultSize={50}>
          <div className="flex h-full items-center justify-center p-6 text-sm">
            one
          </div>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={50}>
          <div className="flex h-full items-center justify-center p-6 text-sm">
            two
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </Row>
    <Row
      label="vertical"
      jsx={`<ResizablePanelGroup direction="vertical"><ResizablePanel>top</ResizablePanel><ResizableHandle /><ResizablePanel>bottom</ResizablePanel></ResizablePanelGroup>`}
    >
      <ResizablePanelGroup
        direction="vertical"
        className="min-h-[200px] w-full max-w-md rounded-lg border"
      >
        <ResizablePanel defaultSize={50}>
          <div className="flex h-full items-center justify-center p-4 text-sm">
            top
          </div>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={50}>
          <div className="flex h-full items-center justify-center p-4 text-sm">
            bottom
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </Row>
  </div>
);

export default preview;
