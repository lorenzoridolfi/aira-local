import { useEffect, useState } from "react";
import type { CatalogPreview } from "@aira/ui/lib/catalog-meta";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";

const statesPreviewMods = import.meta.glob<{ default: CatalogPreview }>(
  [
    "../../../../apps/web/packages/aira-ui/src/components/*.states-preview.tsx",
    "../../../../apps/web/packages/aira-ui/src/patterns/*.states-preview.tsx",
  ],
);

interface Props {
  id: string;
  category: "components" | "patterns";
  sizes?: readonly string[];
}

export function ComponentStatesPreview({ id, category, sizes }: Props) {
  const defaultSize = sizes?.[sizes.length - 1];
  const [size, setSize] = useState<string | undefined>(defaultSize);
  const [Preview, setPreview] = useState<CatalogPreview | null>(null);

  useEffect(() => {
    const targetPath = Object.keys(statesPreviewMods).find(
      (p) => p.includes(`/${category}/${id}.states-preview.tsx`),
    );
    if (!targetPath) return;
    statesPreviewMods[targetPath]().then((mod) => setPreview(() => mod.default));
  }, [id, category]);

  if (!Preview) return null;

  return (
    <div className="relative rounded-[var(--radius-lg)] border border-border bg-background overflow-hidden">
      {sizes && sizes.length > 0 && size && (
        <div className="flex justify-end px-4 py-2 border-b border-border bg-muted/30">
          <Tabs value={size} onValueChange={setSize}>
            <TabsList variant="text" size="xs">
              {sizes.map((s) => (
                <TabsTrigger key={s} value={s} className="font-mono">
                  {s}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}
      <div className="flex items-center justify-center p-8 min-h-[160px]">
        <div className="mx-auto max-w-full">
          {Preview({ size })}
        </div>
      </div>
    </div>
  );
}
