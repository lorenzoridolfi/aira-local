import type { CatalogMeta, CatalogPreview, CatalogCategory } from "@aira/ui/lib/catalog-meta";

export type DiscoveryInput = {
  metaMods: Record<string, { default: CatalogMeta }>;
  previewMods: Record<string, { default: CatalogPreview }>;
};

export type RegistryEntry = CatalogMeta & {
  id: string;
  category: CatalogCategory;
  route: string;
  preview: CatalogPreview | null;
};

function stem(path: string): string {
  const m = path.match(/([^/]+)\.(preview|meta)\.[^.]+$/);
  return m ? m[1] : path;
}

function categoryFromPath(path: string): CatalogCategory {
  return path.includes("/patterns/") ? "patterns" : "components";
}

export function buildRegistry(input: DiscoveryInput): readonly RegistryEntry[] {
  const built: RegistryEntry[] = [];
  for (const [path, mod] of Object.entries(input.metaMods)) {
    const id = stem(path);
    const category = categoryFromPath(path);
    const meta = mod.default;
    if (!meta || typeof meta !== "object") continue;
    const previewPath = Object.keys(input.previewMods).find(
      (p) => stem(p) === id && categoryFromPath(p) === category,
    );
    const preview = previewPath ? input.previewMods[previewPath].default ?? null : null;
    built.push({
      ...meta,
      id,
      category: meta.category ?? category,
      route: `/docs/${category}/${id}`,
      preview,
      name: meta.name ?? id,
    });
  }
  built.sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));
  return built;
}

const metaMods = import.meta.glob<{ default: CatalogMeta }>(
  [
    "../../../../apps/web/packages/aira-ui/src/components/*.meta.ts",
    "../../../../apps/web/packages/aira-ui/src/patterns/*.meta.ts",
  ],
  { eager: true },
);
const previewMods = import.meta.glob<{ default: CatalogPreview }>(
  [
    "../../../../apps/web/packages/aira-ui/src/components/*.preview.tsx",
    "../../../../apps/web/packages/aira-ui/src/patterns/*.preview.tsx",
  ],
  { eager: true },
);
const statesPreviewMods = import.meta.glob(
  [
    "../../../../apps/web/packages/aira-ui/src/components/*.states-preview.tsx",
    "../../../../apps/web/packages/aira-ui/src/patterns/*.states-preview.tsx",
  ],
);

export const registry: readonly RegistryEntry[] = buildRegistry({ metaMods, previewMods });

function statesPreviewIdFromPath(p: string): { id: string; category: CatalogCategory } | null {
  const m = p.match(/\/(components|patterns)\/([^/]+)\.states-preview\.tsx$/);
  return m ? { id: m[2], category: m[1] as CatalogCategory } : null;
}

export const statesPreviewKeys: ReadonlySet<string> = new Set(
  Object.keys(statesPreviewMods)
    .map((p) => {
      const m = statesPreviewIdFromPath(p);
      return m ? `${m.category}:${m.id}` : null;
    })
    .filter((v): v is string => v !== null),
);

export function hasStatesPreview(id: string, category: CatalogCategory): boolean {
  return statesPreviewKeys.has(`${category}:${id}`);
}

export function getEntry(id: string, category: CatalogCategory): RegistryEntry | undefined {
  return registry.find((e) => e.id === id && e.category === category);
}

export function getByCategory(category: CatalogCategory): readonly RegistryEntry[] {
  return registry.filter((e) => e.category === category);
}
