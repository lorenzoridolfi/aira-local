import { useEffect, useState } from "react";
import type { CatalogPreview } from "@aira/ui/lib/catalog-meta";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";

const previewMods = import.meta.glob<{ default: CatalogPreview }>(
  [
    "../../../../apps/web/packages/aira-ui/src/components/*.preview.tsx",
    "../../../../apps/web/packages/aira-ui/src/patterns/*.preview.tsx",
  ],
);

interface Props {
  id: string;
  category: "components" | "patterns";
  sizes?: readonly string[];
  /** Modos do preview (ex: "actions", "variants"). Quando presentes, o header
   *  renderiza um nav à esquerda. O primeiro modo é o default. */
  modes?: readonly string[];
}

export function ComponentPreview({ id, category, sizes, modes }: Props) {
  const defaultSize = sizes?.[sizes.length - 1];
  const [size, setSize] = useState<string | undefined>(defaultSize);
  const defaultMode = modes?.[0];
  const [mode, setMode] = useState<string | undefined>(defaultMode);
  const [Preview, setPreview] = useState<CatalogPreview | null>(null);

  useEffect(() => {
    const targetPath = Object.keys(previewMods).find(
      (p) => p.includes(`/${category}/${id}.preview.tsx`),
    );
    if (!targetPath) return;
    previewMods[targetPath]().then((mod) => setPreview(() => mod.default));
  }, [id, category]);

  const hasModes = modes && modes.length > 0;
  const hasSizes = sizes && sizes.length > 0 && size;
  const showHeader = hasModes || hasSizes;

  return (
    <div className="relative rounded-[var(--radius-lg)] border border-border bg-background overflow-hidden">
      {showHeader && (
        <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-muted/30">
          {hasModes ? (
            <Tabs value={mode} onValueChange={setMode}>
              <TabsList variant="text" size="xs">
                {modes!.map((m) => (
                  <TabsTrigger key={m} value={m} className="font-mono">
                    {m}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : (
            <span />
          )}
          {hasSizes ? (
            <Tabs value={size} onValueChange={setSize}>
              <TabsList variant="text" size="xs">
                {sizes!.map((s) => (
                  <TabsTrigger key={s} value={s} className="font-mono">
                    {s}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : (
            <span />
          )}
        </div>
      )}
      <div className="flex items-center justify-center p-8 min-h-[160px]">
        <div className="mx-auto max-w-full">
          {Preview ? (
            <PreviewHost render={Preview} size={size} mode={mode} />
          ) : (
            <span className="text-xs text-muted-foreground">Loading…</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Isola o preview num boundary próprio. Sem isso, qualquer `useState` dentro
 *  do preview function vaza pro `ComponentPreview` pai e causa "Rendered more
 *  hooks than during the previous render" na transição loading → loaded. */
function PreviewHost({
  render,
  size,
  mode,
}: {
  render: CatalogPreview;
  size?: string;
  mode?: string;
}) {
  return <>{render({ size, mode })}</>;
}
