#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_COMPONENTS_DIR = join(__dirname, "..", "src", "components");

export function extractVariants(tsxSrc) {
  const cvaMatch = tsxSrc.match(/cva\s*\([^,]+,\s*\{[\s\S]*?variants:\s*\{[\s\S]*?variant:\s*\{([\s\S]*?)\}\s*[,}]/);
  if (!cvaMatch) return null;
  const body = cvaMatch[1];
  const names = [...body.matchAll(/(?:^|[\n,{])\s*(["']?)([\w-]+)\1\s*:/g)].map((m) => m[2]);
  return names.length > 0 ? names : null;
}

function toPascalCase(kebab) {
  return kebab.split(/[-_]/).map((p) => p[0].toUpperCase() + p.slice(1)).join("");
}

export function buildPreview(name, variants, group = "A") {
  const Pascal = toPascalCase(name);
  if (group === "C") return buildGroupC(Pascal, name);
  if (group === "E") return buildGroupE(Pascal, name);
  return buildGroupA(Pascal, name, variants);
}

function buildGroupA(Pascal, kebab, variants) {
  const vs = variants ?? ["default"];
  const variantsLine = vs.map((v) => `"${v}"`).join(", ");
  const hoverEntries = vs.map((v) => `  ${JSON.stringify(v)}: "bg-accent/10 dark:bg-accent/20",`).join("\n");
  return `import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { ${Pascal} } from "./${kebab}";
import type { CatalogPreview } from "../lib/catalog-meta";

// TODO(ds-catalog-doc): revisar children semântico — naming-conventions.md
const variants = [${variantsLine}] as const;

const hoverClass: Record<typeof variants[number], string> = {
${hoverEntries}
};

function CopyVariantButton({ jsx }: { jsx: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard.writeText(jsx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button type="button" onClick={handleCopy} aria-label={\`Copiar JSX: \${jsx}\`} title={jsx}
      className="inline-flex items-center justify-center size-4 rounded text-muted-foreground/60 hover:text-foreground hover:bg-accent/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
      {copied ? <Check aria-hidden="true" className="size-3 text-success" /> : <Copy aria-hidden="true" className="size-3" />}
    </button>
  );
}

function Row({ label, jsx, children, divider }: { label: string; jsx: string; children: ReactNode; divider?: boolean }) {
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div className={\`flex gap-3 items-center flex-wrap \${divider ? "border-b border-border/60 pb-4" : ""}\`}>
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = ({ size }) => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
      {variants.map((v, i) => (
        <Row key={v} label={v} jsx={\`<${Pascal} variant="\${v}">label</${Pascal}>\`} divider={i < variants.length - 1}>
          <${Pascal} variant={v}>default</${Pascal}>
          <${Pascal} variant={v} className={hoverClass[v]}>hover</${Pascal}>
        </Row>
      ))}
    </div>
  );
};

export default preview;
`;
}

function buildGroupC(Pascal, kebab) {
  return `import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { ${Pascal} } from "./${kebab}";
import type { CatalogPreview } from "../lib/catalog-meta";

function CopyVariantButton({ jsx }: { jsx: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard.writeText(jsx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button type="button" onClick={handleCopy} aria-label={\`Copiar JSX: \${jsx}\`} title={jsx}
      className="inline-flex items-center justify-center size-4 rounded text-muted-foreground/60 hover:text-foreground hover:bg-accent/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
      {copied ? <Check aria-hidden="true" className="size-3 text-success" /> : <Copy aria-hidden="true" className="size-3" />}
    </button>
  );
}

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-center w-full">
    <span className="flex items-center gap-1.5 justify-self-end self-center text-tiny font-mono text-muted-foreground pr-2">
      default
      <CopyVariantButton jsx={\`<${Pascal}>content</${Pascal}>\`} />
    </span>
    <div className="flex gap-3 items-center flex-wrap">
      <${Pascal}>content</${Pascal}>
    </div>
  </div>
);

export default preview;
`;
}

function buildGroupE(Pascal, kebab) {
  return `import { ${Pascal} } from "./${kebab}";
import type { CatalogPreview } from "../lib/catalog-meta";

const preview: CatalogPreview = () => (
  <div className="flex flex-wrap items-end gap-6 w-full">
    <${Pascal} size="xs">title xs</${Pascal}>
    <${Pascal} size="sm">title sm</${Pascal}>
    <${Pascal} size="md">title md</${Pascal}>
  </div>
);

export default preview;
`;
}

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      force: { type: "boolean" },
      group: { type: "string", default: "A" },
    },
    allowPositionals: true,
  });

  const name = positionals[0];
  if (!name) {
    console.error("usage: ds:new-preview <comp> [--force] [--group=A|B|C|D|E]");
    process.exit(1);
  }

  const dir = process.env.DS_COMPONENTS_DIR ?? DEFAULT_COMPONENTS_DIR;
  const tsxPath = join(dir, `${name}.tsx`);
  const previewPath = join(dir, `${name}.preview.tsx`);

  if (!existsSync(tsxPath)) {
    console.error(`✗ ${name}.tsx not found at ${tsxPath}`);
    process.exit(1);
  }
  if (existsSync(previewPath) && !values.force) {
    console.error(`✗ ${name}.preview.tsx already exists. Use --force to overwrite.`);
    process.exit(1);
  }

  const tsxSrc = await readFile(tsxPath, "utf8");
  const variants = extractVariants(tsxSrc);
  const output = buildPreview(name, variants, values.group ?? "A");
  await writeFile(previewPath, output, "utf8");

  console.log(`✓ ${name}.preview.tsx criado`);
  console.log(`  Variants detectados: ${variants ? variants.join(", ") : "nenhum (preview default-only)"}`);
  console.log(`  Group: ${values.group ?? "A"}`);
  console.log(`  Próximo: pnpm ds:check-preview ${name}`);
}

const invokedAsScript = (() => {
  if (!process.argv[1]) return false;
  const argvUrl = `file://${process.argv[1].replace(/\\/g, "/")}`;
  return import.meta.url === argvUrl || import.meta.url === argvUrl.replace(/^file:\/\/([A-Za-z]:)/, "file:///$1");
})();

if (invokedAsScript) {
  main().catch((err) => {
    console.error(err);
    process.exit(2);
  });
}
