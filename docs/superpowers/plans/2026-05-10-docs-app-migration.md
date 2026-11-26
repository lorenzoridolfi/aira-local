# Aira Docs App Migration — Phase 1: Foundation + Auto-Discovered Component Pages

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up `apps/docs` (Astro) inside the monorepo, with auto-discovered pages for all `@aira/ui` components and patterns, matching `D:\Git\aira-docs` visual treatment. Replaces both `D:\Git\aira-docs` and `packages/web/aira-ui/catalog` as the single source of truth.

**Architecture:** Astro 6 + React 19 + Tailwind 4 app under `apps/docs`. A `[id].astro` dynamic route uses Astro's `getStaticPaths` + Vite's `import.meta.glob` to consume the existing `*.meta.ts` + `*.preview.tsx` files co-located with each component in `packages/web/aira-ui/src`. Static build (`astro build`) emits one HTML per component for CDN hosting; React islands hydrate only the live preview area.

**Tech Stack:** Astro 6, React 19, Tailwind 4, MDX (Phase 2), `@aira/ui`, `@aira/design-tokens`, Shiki, pnpm workspaces, Turbo.

**Out of scope (deferred to follow-up plans):** Token pages (Colors/Typography/Spacing/Radius/Animations), MDX guides, deletion of `D:\Git\aira-docs` and `packages/web/aira-ui/catalog`. Those land once Phase 1 is green.

**Pre-execution decisions (locked 2026-05-10):**
- Use `file:../../packages/web/...` for internal deps (matches `apps/web` convention)
- Pin `react@^19.0.0` / `react-dom@^19.0.0` (matches `apps/web`)
- Branch: continue on `feat/vibefrontv2` (no worktree)
- `@aira/ui` must expose `./lib/catalog-meta` in its `exports` map — handled by Task 0

---

## File Structure

```
apps/docs/                                  ← NEW Astro app
├── package.json                            workspace dep on @aira/ui + @aira/design-tokens
├── astro.config.mjs                        React + Vite preserveSymlinks + Tailwind plugin
├── tsconfig.json                           extends ../../packages/tsconfig
├── env.d.ts                                Astro types
├── public/
│   ├── favicon.svg
│   └── favicon.ico
└── src/
    ├── styles/
    │   └── global.css                      tokens import + tailwind + @source for @aira/ui
    ├── lib/
    │   ├── catalog-discovery.ts            wraps import.meta.glob, returns typed registry
    │   └── catalog-discovery.test.ts       vitest — registry shape + entry lookup
    ├── config/
    │   └── navigation.ts                   sidebar groupings (Form, Data Display, etc.)
    ├── layouts/
    │   ├── BaseLayout.astro                <html>, <head>, theme init script
    │   └── DocsLayout.astro                Sidebar + Header + <slot/>
    ├── components/
    │   ├── Sidebar.astro                   nav from config + auto-discovered entries
    │   ├── Header.astro                    breadcrumb + ThemeToggle
    │   ├── ThemeToggle.astro               <button> + inline script for class toggle
    │   ├── ComponentPreview.tsx            React island wrapping a CatalogPreview fn
    │   ├── PropsTable.astro                renders MetaProp[] as table
    │   ├── CodeBlock.astro                 Shiki-highlighted block
    │   ├── DoDontList.astro                side-by-side dos/donts
    │   └── BadgeChips.astro                radix/pattern/incomplete chips
    └── pages/
        ├── index.astro                     landing (port from aira-docs)
        ├── docs/
        │   ├── index.astro                 intro
        │   ├── installation.astro          port from aira-docs
        │   ├── components/
        │   │   └── [id].astro              dynamic — getStaticPaths over meta files
        │   └── patterns/
        │       └── [id].astro              dynamic — same pattern, /patterns/ glob
```

**Locked decisions:**
- One file per UI concern: layouts split from components, registry split from pages.
- Dynamic routes own all component/pattern docs — no per-component `.astro` files.
- React island only inside `ComponentPreview.tsx`; everything else stays Astro/static for SEO and lighter HTML.
- Discovery lives in `apps/docs/src/lib`, NOT in `@aira/ui`. The lib package stays preview-data-only; consumers (this app) own the catalog assembly.

---

## Task 0: Expose `catalog-meta` types from `@aira/ui`

**Files:**
- Modify: `packages/web/aira-ui/package.json`

- [ ] **Step 1: Add `./lib/catalog-meta` to exports**

Edit `packages/web/aira-ui/package.json` exports section. Change:
```json
"exports": {
  ".": "./src/index.ts",
  "./lib/utils": "./src/lib/utils.ts",
  ...
}
```
to:
```json
"exports": {
  ".": "./src/index.ts",
  "./lib/utils": "./src/lib/utils.ts",
  "./lib/catalog-meta": "./src/lib/catalog-meta.ts",
  ...
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/web/aira-ui/package.json
git commit -m "feat(@aira/ui): expose lib/catalog-meta in package exports"
```

---

## Task 1: Scaffold `apps/docs` package

**Files:**
- Create: `apps/docs/package.json`
- Create: `apps/docs/tsconfig.json`
- Create: `apps/docs/astro.config.mjs`
- Create: `apps/docs/env.d.ts`
- Create: `apps/docs/public/favicon.svg` (copy from `D:\Git\aira-docs\public\favicon.svg`)
- Create: `apps/docs/public/favicon.ico` (copy from `D:\Git\aira-docs\public\favicon.ico`)

- [ ] **Step 1: Create `apps/docs/package.json`**

```json
{
  "name": "docs",
  "private": true,
  "version": "0.0.1",
  "type": "module",
  "scripts": {
    "dev": "astro dev --port 5811 --host",
    "build": "astro build",
    "preview": "astro preview",
    "typecheck": "astro check",
    "clean": "node ../../scripts/clean.mjs dist .astro .turbo"
  },
  "dependencies": {
    "@aira/design-tokens": "file:../../packages/web/aira-design-tokens",
    "@aira/ui": "file:../../packages/web/aira-ui",
    "@astrojs/mdx": "^5.0.3",
    "@astrojs/react": "^5.0.3",
    "@tailwindcss/vite": "^4.2.2",
    "astro": "^6.1.4",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "shiki": "^4.0.2",
    "tailwindcss": "^4.2.2"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "typescript": "^5.9.3",
    "vitest": "^4.1.4"
  }
}
```

> **Note:** `workspace:*` resolves to `packages/web/aira-ui` and `packages/web/aira-design-tokens` via pnpm workspace — replaces the broken `file:../MJV-design-system/...` link in the standalone aira-docs.

- [ ] **Step 2: Create `apps/docs/tsconfig.json`**

```json
{
  "extends": "astro/tsconfigs/strict",
  "include": ["src/**/*", "env.d.ts"],
  "exclude": ["dist", ".astro"],
  "compilerOptions": {
    "jsx": "preserve",
    "jsxImportSource": "react",
    "strict": true,
    "skipLibCheck": true
  }
}
```

- [ ] **Step 3: Create `apps/docs/astro.config.mjs`**

```js
// @ts-check
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import mdx from "@astrojs/mdx";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  integrations: [react(), mdx()],
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      preserveSymlinks: true,
    },
  },
});
```

- [ ] **Step 4: Create `apps/docs/env.d.ts`**

```ts
/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />
```

- [ ] **Step 5: Copy favicons**

Copy `D:\Git\aira-docs\public\favicon.svg` → `apps/docs/public/favicon.svg`
Copy `D:\Git\aira-docs\public\favicon.ico` → `apps/docs/public/favicon.ico`

- [ ] **Step 6: Commit**

```bash
git add apps/docs/package.json apps/docs/tsconfig.json apps/docs/astro.config.mjs apps/docs/env.d.ts apps/docs/public
git commit -m "feat(docs): scaffold apps/docs Astro package"
```

---

## Task 2: Wire monorepo workspace + turbo

**Files:**
- Modify: `pnpm-workspace.yaml` (already includes `apps/*` — verify)
- Modify: `turbo.json` (no changes — `dev`/`build` already covered)
- Run: `pnpm install` from repo root

- [ ] **Step 1: Verify `pnpm-workspace.yaml` covers `apps/*`**

Read: `pnpm-workspace.yaml`
Expected: contains `- 'apps/*'` (already present per `pnpm-workspace.yaml:2`)

- [ ] **Step 2: Run install from repo root**

Run: `pnpm install`
Expected: resolves `@aira/ui` and `@aira/design-tokens` from `packages/web`, no peer warnings beyond what other apps already produce.

- [ ] **Step 3: Verify Astro skeleton boots (smoke test, no pages yet)**

Create temporary `apps/docs/src/pages/index.astro`:

```astro
---
---
<h1>docs scaffold ok</h1>
```

Run: `pnpm --filter docs dev`
Expected: server on `http://localhost:5811`, page returns "docs scaffold ok".
Stop server (Ctrl+C). Delete the temporary file (next task replaces it).

- [ ] **Step 4: Commit**

```bash
git add pnpm-lock.yaml
git commit -m "chore(docs): wire docs app into pnpm workspace"
```

---

## Task 3: Global styles + Tailwind tokens

**Files:**
- Create: `apps/docs/src/styles/global.css`

- [ ] **Step 1: Create `apps/docs/src/styles/global.css`**

```css
@import "@aira/design-tokens/tailwind-preset.css";
@import "tailwindcss";

@source "../../../../packages/web/aira-ui/src/**/*.{ts,tsx}";

@layer base {
  body {
    @apply antialiased;
  }
}
```

> **Why the relative `@source`:** Tailwind v4 needs to scan `@aira/ui` source for class extraction. Relative path bypasses pnpm symlink quirks; resolves to the actual workspace files.

- [ ] **Step 2: Commit**

```bash
git add apps/docs/src/styles/global.css
git commit -m "feat(docs): add Tailwind tokens + @aira/ui source scanning"
```

---

## Task 4: Catalog discovery utility (with test)

**Files:**
- Create: `apps/docs/src/lib/catalog-discovery.ts`
- Create: `apps/docs/src/lib/catalog-discovery.test.ts`
- Create: `apps/docs/vitest.config.ts`

- [ ] **Step 1: Create `apps/docs/vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
```

- [ ] **Step 2: Write failing test `apps/docs/src/lib/catalog-discovery.test.ts`**

```ts
import { describe, it, expect } from "vitest";
import { buildRegistry, type DiscoveryInput } from "./catalog-discovery";

describe("buildRegistry", () => {
  it("merges meta + preview by stem and assigns category from path", () => {
    const input: DiscoveryInput = {
      metaMods: {
        "../../../../packages/web/aira-ui/src/components/button.meta.ts": {
          default: { name: "Button", description: "Click me" },
        },
        "../../../../packages/web/aira-ui/src/patterns/combobox.meta.ts": {
          default: { name: "Combobox", description: "Search + select" },
        },
      },
      previewMods: {
        "../../../../packages/web/aira-ui/src/components/button.preview.tsx": {
          default: () => null,
        },
      },
    };
    const registry = buildRegistry(input);
    expect(registry).toHaveLength(2);
    const button = registry.find((e) => e.id === "button");
    expect(button?.category).toBe("components");
    expect(button?.preview).toBeDefined();
    const combobox = registry.find((e) => e.id === "combobox");
    expect(combobox?.category).toBe("patterns");
    expect(combobox?.preview).toBeNull();
  });

  it("getEntry returns entry by id, undefined otherwise", () => {
    const input: DiscoveryInput = {
      metaMods: {
        "../../../../packages/web/aira-ui/src/components/badge.meta.ts": {
          default: { name: "Badge", description: "Label" },
        },
      },
      previewMods: {},
    };
    const registry = buildRegistry(input);
    expect(registry.find((e) => e.id === "badge")?.name).toBe("Badge");
    expect(registry.find((e) => e.id === "missing")).toBeUndefined();
  });

  it("sorts entries by name alphabetically", () => {
    const input: DiscoveryInput = {
      metaMods: {
        "../../../../packages/web/aira-ui/src/components/zebra.meta.ts": {
          default: { name: "Zebra", description: "" },
        },
        "../../../../packages/web/aira-ui/src/components/alpha.meta.ts": {
          default: { name: "Alpha", description: "" },
        },
      },
      previewMods: {},
    };
    const registry = buildRegistry(input);
    expect(registry.map((e) => e.name)).toEqual(["Alpha", "Zebra"]);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter docs exec vitest run src/lib/catalog-discovery.test.ts`
Expected: FAIL with "Cannot find module './catalog-discovery'".

- [ ] **Step 4: Create `apps/docs/src/lib/catalog-discovery.ts`**

```ts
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
    "../../../../packages/web/aira-ui/src/components/*.meta.ts",
    "../../../../packages/web/aira-ui/src/patterns/*.meta.ts",
  ],
  { eager: true },
);
const previewMods = import.meta.glob<{ default: CatalogPreview }>(
  [
    "../../../../packages/web/aira-ui/src/components/*.preview.tsx",
    "../../../../packages/web/aira-ui/src/patterns/*.preview.tsx",
  ],
  { eager: true },
);

export const registry: readonly RegistryEntry[] = buildRegistry({ metaMods, previewMods });

export function getEntry(id: string, category: CatalogCategory): RegistryEntry | undefined {
  return registry.find((e) => e.id === id && e.category === category);
}

export function getByCategory(category: CatalogCategory): readonly RegistryEntry[] {
  return registry.filter((e) => e.category === category);
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter docs exec vitest run src/lib/catalog-discovery.test.ts`
Expected: PASS — all 3 tests green.

- [ ] **Step 6: Commit**

```bash
git add apps/docs/vitest.config.ts apps/docs/src/lib/catalog-discovery.ts apps/docs/src/lib/catalog-discovery.test.ts apps/docs/package.json
git commit -m "feat(docs): add catalog discovery with import.meta.glob"
```

---

## Task 5: Static navigation config

**Files:**
- Create: `apps/docs/src/config/navigation.ts`

- [ ] **Step 1: Create `apps/docs/src/config/navigation.ts`**

```ts
export interface NavItem {
  title: string;
  href: string;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

/** Static groups (Getting Started + Tokens). Component/pattern groups
    are appended dynamically by Sidebar.astro from the registry. */
export const staticNav: NavGroup[] = [
  {
    title: "Getting Started",
    items: [
      { title: "Introduction", href: "/docs" },
      { title: "Installation", href: "/docs/installation" },
    ],
  },
];

/** Maps a component id to its sidebar group. Components not listed
    fall into "Other". Mirrors aira-docs/src/config/navigation.ts groupings. */
export const componentGroups: Record<string, string> = {
  // Form
  button: "Form", input: "Form", textarea: "Form", checkbox: "Form",
  switch: "Form", select: "Form", "radio-group": "Form", slider: "Form",
  field: "Form", "input-group": "Form", "native-select": "Form",
  "input-otp": "Form", form: "Form", "tag-input": "Form", dropzone: "Form",
  // Data Display
  badge: "Data Display", card: "Data Display", table: "Data Display",
  avatar: "Data Display", separator: "Data Display", skeleton: "Data Display",
  progress: "Data Display", kbd: "Data Display", chart: "Data Display",
  "log-list": "Data Display", "section-card": "Data Display",
  "feed-card": "Data Display", "labeled-progress": "Data Display",
  // Feedback
  alert: "Feedback", spinner: "Feedback", sonner: "Feedback", empty: "Feedback",
  // Overlay
  dialog: "Overlay", "alert-dialog": "Overlay", sheet: "Overlay",
  "dropdown-menu": "Overlay", popover: "Overlay", tooltip: "Overlay",
  drawer: "Overlay", "context-menu": "Overlay", "hover-card": "Overlay",
  menubar: "Overlay",
  // Navigation
  tabs: "Navigation", accordion: "Navigation", breadcrumb: "Navigation",
  pagination: "Navigation", "navigation-menu": "Navigation",
  sidebar: "Navigation", "filter-toolbar": "Navigation",
  // Layout
  "button-group": "Layout", "scroll-area": "Layout", resizable: "Layout",
  collapsible: "Layout", "aspect-ratio": "Layout", "visually-hidden": "Layout",
  // Typography
  heading: "Typography", "typography-component": "Typography",
  // Misc
  "aira-logo": "Brand", "mjv-logo": "Brand", "shine-border": "Effects",
  "segmented-control": "Form", "card-item-toggle": "Form",
  "checkbox-accordion": "Form", "faceted-filter": "Form",
  calendar: "Form", carousel: "Data Display", command: "Overlay",
  label: "Form", toggle: "Form", "toggle-group": "Form",
};

export const groupOrder: string[] = [
  "Form",
  "Data Display",
  "Feedback",
  "Overlay",
  "Navigation",
  "Layout",
  "Typography",
  "Brand",
  "Effects",
  "Other",
];
```

- [ ] **Step 2: Commit**

```bash
git add apps/docs/src/config/navigation.ts
git commit -m "feat(docs): static nav config + component grouping"
```

---

## Task 6: Layouts (Base + Docs)

**Files:**
- Create: `apps/docs/src/layouts/BaseLayout.astro`
- Create: `apps/docs/src/layouts/DocsLayout.astro`

- [ ] **Step 1: Create `apps/docs/src/layouts/BaseLayout.astro`**

```astro
---
import "../styles/global.css";

interface Props {
  title: string;
  description?: string;
}

const { title, description = "Aira Design System Documentation" } = Astro.props;
---

<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content={description} />
    <title>{title} | Aira Design System</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <script is:inline>
      // Theme init before paint to avoid flash
      const stored = localStorage.getItem("aira-theme");
      const dark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
      document.documentElement.classList.toggle("dark", dark);
    </script>
  </head>
  <body class="min-h-screen bg-background text-foreground">
    <slot />
  </body>
</html>
```

- [ ] **Step 2: Create `apps/docs/src/layouts/DocsLayout.astro`**

```astro
---
import BaseLayout from "./BaseLayout.astro";
import Sidebar from "../components/Sidebar.astro";
import Header from "../components/Header.astro";

interface Props {
  title: string;
  description?: string;
}

const { title, description } = Astro.props;
---

<BaseLayout title={title} description={description}>
  <div class="flex min-h-screen">
    <aside class="hidden lg:flex w-64 shrink-0 border-r border-border">
      <Sidebar currentPath={Astro.url.pathname} />
    </aside>
    <div class="flex-1 flex flex-col min-w-0">
      <Header />
      <main class="flex-1 px-6 py-10 md:px-10 lg:px-16 max-w-4xl">
        <slot />
      </main>
    </div>
  </div>
</BaseLayout>
```

- [ ] **Step 3: Commit**

```bash
git add apps/docs/src/layouts
git commit -m "feat(docs): base + docs layouts"
```

---

## Task 7: Sidebar with auto-discovered groups

**Files:**
- Create: `apps/docs/src/components/Sidebar.astro`

- [ ] **Step 1: Create `apps/docs/src/components/Sidebar.astro`**

```astro
---
import { staticNav, componentGroups, groupOrder, type NavGroup } from "../config/navigation";
import { registry } from "../lib/catalog-discovery";

interface Props {
  currentPath: string;
}

const { currentPath } = Astro.props;

function isActive(href: string): boolean {
  const a = currentPath.replace(/\/$/, "");
  const b = href.replace(/\/$/, "");
  return a === b;
}

// Build component groups from registry + componentGroups map
const componentsByGroup = new Map<string, { title: string; href: string }[]>();
for (const entry of registry.filter((e) => e.category === "components")) {
  const group = componentGroups[entry.id] ?? "Other";
  const arr = componentsByGroup.get(group) ?? [];
  arr.push({ title: entry.name, href: entry.route });
  componentsByGroup.set(group, arr);
}

// Patterns are flat
const patterns = registry
  .filter((e) => e.category === "patterns")
  .map((e) => ({ title: e.name, href: e.route }));

const dynamicGroups: NavGroup[] = [];
for (const groupName of groupOrder) {
  const items = componentsByGroup.get(groupName);
  if (items && items.length > 0) {
    items.sort((a, b) => a.title.localeCompare(b.title));
    dynamicGroups.push({ title: groupName, items });
  }
}
if (patterns.length > 0) {
  patterns.sort((a, b) => a.title.localeCompare(b.title));
  dynamicGroups.push({ title: "Patterns", items: patterns });
}

const allGroups = [...staticNav, ...dynamicGroups];
---

<nav class="flex flex-col h-full overflow-y-auto py-6 px-4">
  <a href="/" class="font-dm-sans text-lg font-semibold tracking-tight mb-6 px-2">
    Aira<span class="text-primary">UI</span>
  </a>
  {allGroups.map((group) => (
    <div class="mb-4">
      <h4 class="px-2 mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {group.title}
      </h4>
      <ul class="space-y-0.5">
        {group.items.map((item) => (
          <li>
            <a
              href={item.href}
              class:list={[
                "block px-2 py-1.5 text-sm rounded-[var(--radius-md)] transition-[color,background-color]",
                isActive(item.href)
                  ? "bg-primary/10 text-primary font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-accent/10",
              ]}
            >
              {item.title}
            </a>
          </li>
        ))}
      </ul>
    </div>
  ))}
</nav>
```

- [ ] **Step 2: Commit**

```bash
git add apps/docs/src/components/Sidebar.astro
git commit -m "feat(docs): sidebar with auto-discovered groups"
```

---

## Task 8: Header + ThemeToggle

**Files:**
- Create: `apps/docs/src/components/Header.astro`
- Create: `apps/docs/src/components/ThemeToggle.astro`

- [ ] **Step 1: Create `apps/docs/src/components/ThemeToggle.astro`**

```astro
---
---
<button
  id="aira-theme-toggle"
  type="button"
  aria-label="Toggle theme"
  class="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground hover:bg-accent/10 transition-[color,background-color]"
>
  <svg class="size-4 hidden dark:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
  <svg class="size-4 block dark:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
</button>
<script>
  const btn = document.getElementById("aira-theme-toggle");
  btn?.addEventListener("click", () => {
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("aira-theme", isDark ? "dark" : "light");
  });
</script>
```

- [ ] **Step 2: Create `apps/docs/src/components/Header.astro`**

```astro
---
import ThemeToggle from "./ThemeToggle.astro";
const path = Astro.url.pathname.replace(/\/$/, "");
const parts = path.split("/").filter(Boolean);
---
<header class="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-background/80 backdrop-blur-sm px-6">
  <div class="flex items-center gap-3">
    <a href="/" class="font-dm-sans text-lg font-semibold tracking-tight">
      Aira<span class="text-primary">UI</span>
    </a>
    {parts.length > 0 && (
      <nav aria-label="Breadcrumb" class="text-muted-foreground text-xs flex items-center gap-1">
        {parts.map((part, i) => (
          <>
            <span aria-hidden="true">/</span>
            <span class:list={[i === parts.length - 1 ? "text-foreground" : ""]}>{part}</span>
          </>
        ))}
      </nav>
    )}
  </div>
  <ThemeToggle />
</header>
```

- [ ] **Step 3: Commit**

```bash
git add apps/docs/src/components/Header.astro apps/docs/src/components/ThemeToggle.astro
git commit -m "feat(docs): header with breadcrumb + theme toggle"
```

---

## Task 9: ComponentPreview React island

**Files:**
- Create: `apps/docs/src/components/ComponentPreview.tsx`

- [ ] **Step 1: Create `apps/docs/src/components/ComponentPreview.tsx`**

```tsx
import { useState } from "react";
import type { CatalogPreview } from "@aira/ui/lib/catalog-meta";

interface Props {
  preview: CatalogPreview;
  sizes?: readonly string[];
}

export function ComponentPreview({ preview, sizes }: Props) {
  const defaultSize = sizes?.[sizes.length - 1];
  const [size, setSize] = useState<string | undefined>(defaultSize);

  return (
    <div className="relative rounded-[var(--radius-lg)] border border-border bg-background">
      {sizes && sizes.length > 0 && (
        <div className="flex gap-1 px-3 py-2 border-b border-border">
          {sizes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSize(s)}
              className={`px-2 py-1 text-xs font-mono rounded-[var(--radius-sm)] transition-colors ${
                size === s ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-center p-8 min-h-[160px]">
        {preview({ size })}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/docs/src/components/ComponentPreview.tsx
git commit -m "feat(docs): ComponentPreview React island"
```

---

## Task 10: PropsTable, CodeBlock, DoDontList, BadgeChips

**Files:**
- Create: `apps/docs/src/components/PropsTable.astro`
- Create: `apps/docs/src/components/CodeBlock.astro`
- Create: `apps/docs/src/components/DoDontList.astro`
- Create: `apps/docs/src/components/BadgeChips.astro`

- [ ] **Step 1: Create `apps/docs/src/components/PropsTable.astro`**

```astro
---
import type { MetaProp } from "@aira/ui/lib/catalog-meta";

interface Props {
  props: readonly MetaProp[];
}
const { props } = Astro.props;
---
<div class="overflow-x-auto rounded-[var(--radius-lg)] border border-border">
  <table class="w-full text-sm">
    <thead class="bg-muted/50">
      <tr>
        <th class="px-4 py-2 text-left font-semibold">Prop</th>
        <th class="px-4 py-2 text-left font-semibold">Type</th>
        <th class="px-4 py-2 text-left font-semibold">Default</th>
        <th class="px-4 py-2 text-left font-semibold">Description</th>
      </tr>
    </thead>
    <tbody>
      {props.map((p) => (
        <tr class="border-t border-border">
          <td class="px-4 py-2 font-mono text-primary">{p.name}</td>
          <td class="px-4 py-2 font-mono text-xs text-muted-foreground">{p.type}</td>
          <td class="px-4 py-2 font-mono text-xs">{p.default ?? "—"}</td>
          <td class="px-4 py-2 text-muted-foreground">{p.description ?? ""}</td>
        </tr>
      ))}
    </tbody>
  </table>
</div>
```

- [ ] **Step 2: Create `apps/docs/src/components/CodeBlock.astro`**

```astro
---
import { codeToHtml } from "shiki";

interface Props {
  code: string;
  lang?: string;
  filename?: string;
}
const { code, lang = "tsx", filename } = Astro.props;
const html = await codeToHtml(code, {
  lang,
  themes: { light: "github-light", dark: "github-dark" },
});
---
<div class="rounded-[var(--radius-lg)] border border-border overflow-hidden">
  {filename && (
    <div class="px-4 py-2 border-b border-border text-xs font-mono text-muted-foreground bg-muted/30">
      {filename}
    </div>
  )}
  <div class="text-sm" set:html={html} />
</div>
```

- [ ] **Step 3: Create `apps/docs/src/components/DoDontList.astro`**

```astro
---
interface Props {
  dos?: readonly string[];
  donts?: readonly string[];
}
const { dos, donts } = Astro.props;
const hasContent = (dos && dos.length > 0) || (donts && donts.length > 0);
---
{hasContent && (
  <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
    {dos && dos.length > 0 && (
      <section>
        <h2 class="text-h4 text-success mb-3">Do</h2>
        <ul class="space-y-2 text-small">
          {dos.map((d) => (
            <li class="flex gap-2">
              <span class="text-success shrink-0" aria-hidden="true">✓</span>
              <span>{d}</span>
            </li>
          ))}
        </ul>
      </section>
    )}
    {donts && donts.length > 0 && (
      <section>
        <h2 class="text-h4 text-destructive mb-3">Don't</h2>
        <ul class="space-y-2 text-small">
          {donts.map((d) => (
            <li class="flex gap-2">
              <span class="text-destructive shrink-0" aria-hidden="true">✗</span>
              <span>{d}</span>
            </li>
          ))}
        </ul>
      </section>
    )}
  </div>
)}
```

- [ ] **Step 4: Create `apps/docs/src/components/BadgeChips.astro`**

```astro
---
interface Props {
  radix?: boolean | string;
  pattern?: string;
  incomplete?: boolean;
}
const { radix, pattern, incomplete } = Astro.props;
---
<div class="flex items-center gap-2 flex-wrap">
  {radix && (
    <span class="inline-flex items-center px-2 py-0.5 text-xs rounded-full border border-border text-muted-foreground">
      Radix
    </span>
  )}
  {pattern && (
    <span class="inline-flex items-center px-2 py-0.5 text-xs rounded-full border border-border text-muted-foreground">
      {pattern}
    </span>
  )}
  {incomplete && (
    <span class="inline-flex items-center px-2 py-0.5 text-xs rounded-full bg-warning/10 text-warning border border-warning/30">
      Incomplete
    </span>
  )}
</div>
```

- [ ] **Step 5: Add `shiki` to apps/docs/package.json dependencies**

Already added in Task 1, Step 1 (`"shiki": "^4.0.2"`). Verify with: `grep '"shiki"' apps/docs/package.json` — expected match.

- [ ] **Step 6: Commit**

```bash
git add apps/docs/src/components
git commit -m "feat(docs): PropsTable, CodeBlock, DoDontList, BadgeChips"
```

---

## Task 11: Dynamic component page `[id].astro`

**Files:**
- Create: `apps/docs/src/pages/docs/components/[id].astro`

- [ ] **Step 1: Create `apps/docs/src/pages/docs/components/[id].astro`**

```astro
---
import DocsLayout from "../../../layouts/DocsLayout.astro";
import { ComponentPreview } from "../../../components/ComponentPreview";
import PropsTable from "../../../components/PropsTable.astro";
import CodeBlock from "../../../components/CodeBlock.astro";
import DoDontList from "../../../components/DoDontList.astro";
import BadgeChips from "../../../components/BadgeChips.astro";
import { getByCategory } from "../../../lib/catalog-discovery";

export async function getStaticPaths() {
  return getByCategory("components").map((entry) => ({
    params: { id: entry.id },
    props: { entry },
  }));
}

const { entry } = Astro.props;

const importLine = entry.exports && entry.exports.length > 0
  ? `import { ${entry.exports.join(", ")} } from "@aira/ui/components/${entry.id}";`
  : null;

const PREVIEW_SIZES: Record<string, readonly string[]> = {
  button: ["xs", "sm", "md", "lg"],
  tabs: ["xs", "sm", "md"],
};
const sizes = PREVIEW_SIZES[entry.id];
---

<DocsLayout title={entry.name}>
  <div class="space-y-10">
    <div>
      <div class="flex items-center gap-3 mb-2 flex-wrap">
        <h1 class="font-dm-sans text-3xl font-semibold tracking-tight">{entry.name}</h1>
        <BadgeChips radix={entry.radix} pattern={entry.pattern} incomplete={entry.incomplete} />
      </div>
      <p class="text-lg text-muted-foreground leading-relaxed">{entry.description}</p>
    </div>

    {importLine && (
      <section>
        <h2 class="text-xl font-semibold mb-4">Installation</h2>
        <CodeBlock code={importLine} lang="tsx" filename={`${entry.id}.tsx`} />
      </section>
    )}

    {entry.preview && (
      <section>
        <h2 class="text-xl font-semibold mb-4">Preview</h2>
        <ComponentPreview client:load preview={entry.preview} sizes={sizes} />
      </section>
    )}

    {entry.props && entry.props.length > 0 && (
      <section>
        <h2 class="text-xl font-semibold mb-4">Props</h2>
        <PropsTable props={entry.props} />
      </section>
    )}

    {entry.cssClasses && entry.cssClasses.length > 0 && (
      <section>
        <h2 class="text-xl font-semibold mb-3">CSS Classes</h2>
        <p class="text-sm text-muted-foreground mb-3">
          Classes geradas pelo preset. Clique em qualquer chip para copiar.
        </p>
        <div class="flex flex-wrap gap-2">
          {entry.cssClasses.map((cls) => (
            <code class="text-xs px-2.5 py-1 rounded-md bg-muted font-mono text-primary border border-border">
              {cls}
            </code>
          ))}
        </div>
      </section>
    )}

    {entry.accessibility && entry.accessibility.length > 0 && (
      <section>
        <h2 class="text-xl font-semibold mb-3">Accessibility</h2>
        <ul class="space-y-2 text-sm">
          {entry.accessibility.map((note) => (
            <li class="flex gap-2">
              <span class="text-muted-foreground shrink-0" aria-hidden="true">•</span>
              <span>{note}</span>
            </li>
          ))}
        </ul>
      </section>
    )}

    <DoDontList dos={entry.dos} donts={entry.donts} />
  </div>
</DocsLayout>
```

> **Note on `client:load`:** The preview function is the ONLY hydrated React island. Everything else is server-rendered HTML. The `entry.preview` is a function reference passed as a prop — Astro serializes it via the React integration's component-passing protocol. If serialization fails (functions can't cross the SSR boundary directly in strict cases), fallback is to lazy-import the preview module by id inside ComponentPreview.tsx — see Task 11b below if needed.

- [ ] **Step 2: Run dev server and verify a sample page renders**

Run: `pnpm --filter docs dev`
Open: `http://localhost:5811/docs/components/button`
Expected: page loads, header shows "Button", description visible, preview area renders the variants grid, props table populated.

If preview area is blank with "function cannot be serialized" error, proceed to Task 11b. Otherwise skip.

- [ ] **Step 3: Commit**

```bash
git add apps/docs/src/pages/docs/components
git commit -m "feat(docs): dynamic [id].astro for components"
```

---

## Task 11b (conditional): Lazy-load preview by id inside the island

> **Run only if Task 11 Step 2 fails with serialization error.**

**Files:**
- Modify: `apps/docs/src/components/ComponentPreview.tsx`
- Modify: `apps/docs/src/pages/docs/components/[id].astro`

- [ ] **Step 1: Replace `apps/docs/src/components/ComponentPreview.tsx`**

```tsx
import { useEffect, useState } from "react";
import type { CatalogPreview } from "@aira/ui/lib/catalog-meta";

const previewMods = import.meta.glob<{ default: CatalogPreview }>(
  [
    "../../../../packages/web/aira-ui/src/components/*.preview.tsx",
    "../../../../packages/web/aira-ui/src/patterns/*.preview.tsx",
  ],
);

interface Props {
  id: string;
  category: "components" | "patterns";
  sizes?: readonly string[];
}

export function ComponentPreview({ id, category, sizes }: Props) {
  const defaultSize = sizes?.[sizes.length - 1];
  const [size, setSize] = useState<string | undefined>(defaultSize);
  const [Preview, setPreview] = useState<CatalogPreview | null>(null);

  useEffect(() => {
    const targetPath = Object.keys(previewMods).find(
      (p) => p.includes(`/${category}/${id}.preview.tsx`),
    );
    if (!targetPath) return;
    previewMods[targetPath]().then((mod) => setPreview(() => mod.default));
  }, [id, category]);

  return (
    <div className="relative rounded-[var(--radius-lg)] border border-border bg-background">
      {sizes && sizes.length > 0 && (
        <div className="flex gap-1 px-3 py-2 border-b border-border">
          {sizes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSize(s)}
              className={`px-2 py-1 text-xs font-mono rounded-[var(--radius-sm)] ${
                size === s ? "bg-primary/10 text-primary" : "text-muted-foreground"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-center p-8 min-h-[160px]">
        {Preview ? Preview({ size }) : <span className="text-xs text-muted-foreground">Loading…</span>}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Update `[id].astro` to pass id+category instead of preview function**

Replace the `<ComponentPreview client:load preview={entry.preview} sizes={sizes} />` line with:

```astro
<ComponentPreview client:load id={entry.id} category="components" sizes={sizes} />
```

- [ ] **Step 3: Re-run dev and verify preview renders**

Run: `pnpm --filter docs dev`
Open: `http://localhost:5811/docs/components/button`
Expected: preview renders the button variants grid.

- [ ] **Step 4: Commit**

```bash
git add apps/docs/src/components/ComponentPreview.tsx apps/docs/src/pages/docs/components/\[id\].astro
git commit -m "fix(docs): lazy-load preview module inside React island"
```

---

## Task 12: Dynamic pattern page `[id].astro`

**Files:**
- Create: `apps/docs/src/pages/docs/patterns/[id].astro`

- [ ] **Step 1: Create `apps/docs/src/pages/docs/patterns/[id].astro`**

> **Identical structure to components/[id].astro — only `getByCategory("patterns")` and the import path differ.** Repeating the code in full so the engineer can read this task standalone:

```astro
---
import DocsLayout from "../../../layouts/DocsLayout.astro";
import { ComponentPreview } from "../../../components/ComponentPreview";
import PropsTable from "../../../components/PropsTable.astro";
import CodeBlock from "../../../components/CodeBlock.astro";
import DoDontList from "../../../components/DoDontList.astro";
import BadgeChips from "../../../components/BadgeChips.astro";
import { getByCategory } from "../../../lib/catalog-discovery";

export async function getStaticPaths() {
  return getByCategory("patterns").map((entry) => ({
    params: { id: entry.id },
    props: { entry },
  }));
}

const { entry } = Astro.props;

const importLine = entry.exports && entry.exports.length > 0
  ? `import { ${entry.exports.join(", ")} } from "@aira/ui/patterns/${entry.id}";`
  : null;
---

<DocsLayout title={entry.name}>
  <div class="space-y-10">
    <div>
      <div class="flex items-center gap-3 mb-2 flex-wrap">
        <h1 class="font-dm-sans text-3xl font-semibold tracking-tight">{entry.name}</h1>
        <BadgeChips radix={entry.radix} pattern={entry.pattern} incomplete={entry.incomplete} />
      </div>
      <p class="text-lg text-muted-foreground leading-relaxed">{entry.description}</p>
    </div>

    {importLine && (
      <section>
        <h2 class="text-xl font-semibold mb-4">Installation</h2>
        <CodeBlock code={importLine} lang="tsx" filename={`${entry.id}.tsx`} />
      </section>
    )}

    {entry.preview && (
      <section>
        <h2 class="text-xl font-semibold mb-4">Preview</h2>
        <ComponentPreview client:load preview={entry.preview} />
      </section>
    )}

    {entry.props && entry.props.length > 0 && (
      <section>
        <h2 class="text-xl font-semibold mb-4">Props</h2>
        <PropsTable props={entry.props} />
      </section>
    )}

    {entry.accessibility && entry.accessibility.length > 0 && (
      <section>
        <h2 class="text-xl font-semibold mb-3">Accessibility</h2>
        <ul class="space-y-2 text-sm">
          {entry.accessibility.map((note) => (
            <li class="flex gap-2">
              <span class="text-muted-foreground shrink-0" aria-hidden="true">•</span>
              <span>{note}</span>
            </li>
          ))}
        </ul>
      </section>
    )}

    <DoDontList dos={entry.dos} donts={entry.donts} />
  </div>
</DocsLayout>
```

> **Use Task 11b's `id`/`category` form** if Task 11b was applied: replace the `<ComponentPreview>` line with `<ComponentPreview client:load id={entry.id} category="patterns" />`.

- [ ] **Step 2: Verify a pattern page renders**

Run: `pnpm --filter docs dev`
Open: `http://localhost:5811/docs/patterns/data-table`
Expected: page renders DataTable description, preview, props table.

- [ ] **Step 3: Commit**

```bash
git add apps/docs/src/pages/docs/patterns
git commit -m "feat(docs): dynamic [id].astro for patterns"
```

---

## Task 13: Landing + docs index

**Files:**
- Create: `apps/docs/src/pages/index.astro`
- Create: `apps/docs/src/pages/docs/index.astro`
- Create: `apps/docs/src/pages/docs/installation.astro`

- [ ] **Step 1: Create `apps/docs/src/pages/index.astro`**

```astro
---
import BaseLayout from "../layouts/BaseLayout.astro";
---
<BaseLayout title="Aira Design System">
  <div class="flex min-h-screen flex-col items-center justify-center px-6 text-center">
    <h1 class="font-dm-sans text-5xl font-semibold tracking-tight leading-[1.1] mb-4">
      Aira<span class="text-primary">UI</span>
    </h1>
    <p class="text-xl text-muted-foreground max-w-lg mb-8 leading-relaxed">
      Design system for the Aira monitoring platform. 60+ components, OKLCH tokens, Tailwind v4.
    </p>
    <div class="flex gap-3">
      <a href="/docs" class="inline-flex items-center justify-center h-10 px-6 rounded-[var(--radius-button-md)] bg-primary text-primary-foreground font-medium text-sm hover:bg-primary/90 transition-[background-color]">
        Documentation
      </a>
      <a href="/docs/components/button" class="inline-flex items-center justify-center h-10 px-6 rounded-[var(--radius-button-md)] border border-border text-foreground font-medium text-sm hover:bg-accent/10 transition-[background-color]">
        Components
      </a>
    </div>
  </div>
</BaseLayout>
```

- [ ] **Step 2: Create `apps/docs/src/pages/docs/index.astro`**

```astro
---
import DocsLayout from "../../layouts/DocsLayout.astro";
---
<DocsLayout title="Introduction">
  <div class="space-y-6">
    <h1 class="font-dm-sans text-3xl font-semibold tracking-tight">Introduction</h1>
    <p class="text-lg text-muted-foreground leading-relaxed">
      AiraUI is the design system for the Aira monitoring platform — built on React 19, Tailwind v4, and OKLCH color tokens.
    </p>
    <p>
      Components live in <code class="rounded bg-muted px-1.5 py-0.5 text-xs font-mono">@aira/ui</code> and tokens in <code class="rounded bg-muted px-1.5 py-0.5 text-xs font-mono">@aira/design-tokens</code>. This documentation is auto-generated from the component sources.
    </p>
  </div>
</DocsLayout>
```

- [ ] **Step 3: Create `apps/docs/src/pages/docs/installation.astro`**

```astro
---
import DocsLayout from "../../layouts/DocsLayout.astro";
import CodeBlock from "../../components/CodeBlock.astro";
---
<DocsLayout title="Installation">
  <div class="space-y-8">
    <div>
      <h1 class="font-dm-sans text-3xl font-semibold tracking-tight mb-2">Installation</h1>
      <p class="text-lg text-muted-foreground">Add AiraUI to your app inside the monorepo.</p>
    </div>

    <section>
      <h2 class="text-xl font-semibold mb-4">1. Add workspace dependency</h2>
      <CodeBlock lang="json" filename="package.json" code={`{
  "dependencies": {
    "@aira/ui": "workspace:*",
    "@aira/design-tokens": "workspace:*"
  }
}`} />
    </section>

    <section>
      <h2 class="text-xl font-semibold mb-4">2. Import tokens in your CSS entry</h2>
      <CodeBlock lang="css" filename="global.css" code={`@import "@aira/design-tokens/tailwind-preset.css";
@import "tailwindcss";`} />
    </section>

    <section>
      <h2 class="text-xl font-semibold mb-4">3. Import a component</h2>
      <CodeBlock lang="tsx" code={`import { Button } from "@aira/ui/components/button";

export default function Page() {
  return <Button>Save</Button>;
}`} />
    </section>
  </div>
</DocsLayout>
```

- [ ] **Step 4: Verify landing + docs index**

Run: `pnpm --filter docs dev`
Open: `http://localhost:5811` — landing should render with hero.
Open: `http://localhost:5811/docs` — intro page renders with sidebar.
Open: `http://localhost:5811/docs/installation` — three code blocks render.

- [ ] **Step 5: Commit**

```bash
git add apps/docs/src/pages/index.astro apps/docs/src/pages/docs/index.astro apps/docs/src/pages/docs/installation.astro
git commit -m "feat(docs): landing + intro + installation pages"
```

---

## Task 14: Build smoke test — all pages render

**Files:** none (verification only)

- [ ] **Step 1: Run production build**

Run: `pnpm --filter docs build`
Expected: build succeeds. Output line should report ~75+ pages emitted (1 landing + 3 docs index pages + 70+ components + 7 patterns).

- [ ] **Step 2: Spot-check generated HTML for 3 components**

Run: `ls apps/docs/dist/docs/components/ | head -20`
Expected: directories like `button/`, `dialog/`, `input/`, `card/`, etc.

Open: `apps/docs/dist/docs/components/button/index.html` — search for "Button" headline and "variant" prop in the source. Both must be present in the static HTML (not just hydrated client-side).

- [ ] **Step 3: Run preview to verify deployable artifact works**

Run: `pnpm --filter docs preview`
Open: `http://localhost:4321/docs/components/button`
Expected: identical to dev — page loads, preview hydrates and renders variants.

- [ ] **Step 4: Commit (no file changes — informational)**

If any drift was detected and fixed during verification, commit the fixes. Otherwise skip.

---

## Task 15: Plan handoff doc — what's next

**Files:**
- Create: `apps/docs/README.md`

- [ ] **Step 1: Create `apps/docs/README.md`**

```markdown
# @aira/docs

Astro 6 documentation site for the Aira Design System. Replaces `D:\Git\aira-docs` (deprecated, to be deleted in a follow-up plan).

## Run

- Dev: `pnpm --filter docs dev` (port 5811)
- Build: `pnpm --filter docs build` (output: `dist/`)
- Preview: `pnpm --filter docs preview`
- Test: `pnpm --filter docs exec vitest run`

## How docs are generated

Component and pattern pages are **auto-discovered** from `packages/web/aira-ui/src`:
- Each `*.meta.ts` file becomes a documentation entry
- Each `*.preview.tsx` file becomes the live preview
- Adding a new component to `@aira/ui` automatically gets a new doc page on next build

The dynamic routes `src/pages/docs/components/[id].astro` and `src/pages/docs/patterns/[id].astro` use `getStaticPaths` over `import.meta.glob` results to generate one HTML per entry.

## Out of scope (Phase 1)

- Token pages (Colors, Typography, Spacing, Radius, Animations) — port from `packages/web/aira-ui/catalog/pages/tokens/` in next plan
- MDX guides under `src/content/guides/`
- Deletion of `D:\Git\aira-docs` (separate cleanup plan)
- Deletion of `packages/web/aira-ui/catalog/` (separate cleanup plan)
```

- [ ] **Step 2: Commit**

```bash
git add apps/docs/README.md
git commit -m "docs(docs): README explaining auto-discovery + roadmap"
```

---

## Risks & Rollback

| Risk | Mitigation |
|---|---|
| `import.meta.glob` cannot reach across pnpm workspace boundary with `preserveSymlinks: true` | Relative path `../../../../packages/web/aira-ui/src/...` resolves directly via Vite — no symlink involved. Verified pattern from existing catalog. |
| React preview function can't be serialized across Astro SSR boundary | Task 11b provides lazy-load fallback inside the island. |
| Missing groupings cause components to land in "Other" | `componentGroups` map in `config/navigation.ts` covers all current 70+ components; new ones default to "Other" with no error — explicit warning could be added later. |
| Tailwind v4 source scanning misses dynamic classes from previews | `@source` directive in `global.css` scans the full `@aira/ui/src` tree — same trick as standalone aira-docs. |
| Breaking the existing catalog or aira-docs during migration | Both stay untouched in Phase 1. Phase 1 is purely additive. Decommission is a separate plan. |

**Rollback:** delete `apps/docs/` directory and revert pnpm-lock.yaml. No other parts of the monorepo touched.

---

## Self-Review Checklist (run after writing — completed)

- [x] Spec coverage: scaffold (1-3), discovery (4), nav (5), layouts (6), sidebar (7), header (8), preview island (9), shared components (10), component page (11), pattern page (12), landing (13), build smoke (14), README (15) — all addressed.
- [x] No "TBD"/"TODO"/"add error handling" placeholders.
- [x] Type names consistent: `RegistryEntry`, `CatalogMeta`, `CatalogPreview`, `MetaProp`, `CatalogCategory` used identically across tasks.
- [x] `getByCategory("components")` and `getByCategory("patterns")` signatures match `catalog-discovery.ts` definition.
- [x] Component file paths in steps match the file structure section.
- [x] Every commit has a working state — tests pass at Task 4, dev server boots at Task 11, build succeeds at Task 14.
