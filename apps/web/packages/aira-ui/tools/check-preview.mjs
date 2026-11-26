#!/usr/bin/env node
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = dirname(fileURLToPath(import.meta.url));

const DEFAULT_COMPONENTS_DIR = join(__dirname, "..", "src", "components");

const DEFAULT_ASTRO_PATH = join(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "apps",
  "docs",
  "src",
  "pages",
  "docs",
  "components",
  "[id].astro",
);

const DEFAULT_REGISTRY_PATH = join(__dirname, "semantic-axis-registry.json");

const SEMANTIC_AXIS = new Set(["success", "warning", "error", "info", "destructive"]);

async function loadRegistry() {
  const path = process.env.DS_REGISTRY_PATH ?? DEFAULT_REGISTRY_PATH;
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

export async function checkComponent(componentDir, name, astroPath = null) {
  const errors = [];
  const warnings = [];

  const tsxPath = join(componentDir, `${name}.tsx`);
  const previewPath = join(componentDir, `${name}.preview.tsx`);
  const metaPath = join(componentDir, `${name}.meta.ts`);

  // E1 — gap detection
  if (existsSync(tsxPath) && !existsSync(previewPath)) {
    errors.push({ code: "E1", message: `${name}.preview.tsx missing while ${name}.tsx exists` });
    return { component: name, errors, warnings };
  }
  if (!existsSync(previewPath)) {
    return { component: name, errors, warnings };
  }

  const previewSrc = await readFile(previewPath, "utf8");
  const metaSrc = existsSync(metaPath) ? await readFile(metaPath, "utf8") : null;
  const tsxSrc = existsSync(tsxPath) ? await readFile(tsxPath, "utf8") : null;
  const astroSrc = astroPath && existsSync(astroPath) ? await readFile(astroPath, "utf8") : null;
  const registry = await loadRegistry();

  runChecks({ previewSrc, metaSrc, tsxSrc, astroSrc, registry, errors, warnings, name });

  return { component: name, errors, warnings };
}

function runChecks({ previewSrc, metaSrc, tsxSrc, astroSrc, registry, errors, warnings, name }) {
  // E2 — grid root present
  if (!/grid\s+grid-cols-\[auto_1fr\]/.test(previewSrc)) {
    errors.push({ code: "E2", message: "preview root missing 'grid grid-cols-[auto_1fr]' layout" });
  }

  // E3 — CopyVariantButton presence
  if (!/function\s+CopyVariantButton\s*\(/.test(previewSrc)) {
    errors.push({ code: "E3", message: "CopyVariantButton function missing — required for LLM-readable JSX copy" });
  }

  // E4 — children naming
  const PT_FORBIDDEN = ["conteúdo", "rótulo", "texto", "etiqueta", "valor", "padrão"];
  const OBFUSCATED = ["lorem", "ipsum", "foo", "bar", "baz", "xxx", "..."];
  // Match jsx={`...`} (JSX expression) and jsx=`...` (raw template literal)
  const jsxStrings = [...previewSrc.matchAll(/jsx=\{?`([^`]+)`\}?/g)].map((m) => m[1]);
  for (const jsx of jsxStrings) {
    const inner = jsx.match(/>([^<]+)</);
    if (!inner) continue;
    const children = inner[1].trim().toLowerCase();

    if (PT_FORBIDDEN.some((p) => children.includes(p))) {
      errors.push({ code: "E4", message: `children "${children}" contains PT-BR — use English per naming-conventions.md` });
      continue;
    }
    if (OBFUSCATED.some((p) => children === p || children.includes(p))) {
      errors.push({ code: "E4", message: `children "${children}" is obfuscated placeholder — use semantic English label` });
      continue;
    }
    const compNorm = name.replace(/-/g, "").toLowerCase();
    if (children.replace(/-/g, "").toLowerCase() === compNorm) {
      errors.push({ code: "E4", message: `children "${children}" duplicates component name — pick semantic label from naming-conventions.md` });
    }
  }

  // E5 — exports match
  if (metaSrc && tsxSrc) {
    const metaExports = [...metaSrc.matchAll(/exports:\s*\[([^\]]+)\]/g)].flatMap((m) =>
      [...m[1].matchAll(/["']([\w$]+)["']/g)].map((x) => x[1]),
    );
    const directExports = [
      ...tsxSrc.matchAll(/export\s+(?:const|function|class|let|var|interface|type)\s+(\w+)/g),
    ].map((m) => m[1]);
    // Em `export { foo as bar }`, o nome público é `bar` — captura o alias quando presente.
    const namedExports = [...tsxSrc.matchAll(/export\s*\{([^}]+)\}/g)].flatMap((m) =>
      [...m[1].matchAll(/(\w+)(?:\s+as\s+(\w+))?/g)].map((x) => x[2] ?? x[1]),
    );
    const tsxExports = [...new Set([...directExports, ...namedExports])];
    const missingInTsx = metaExports.filter((e) => !tsxExports.includes(e));
    if (missingInTsx.length > 0) {
      errors.push({
        code: "E5",
        message: `meta.exports references missing in .tsx: ${missingInTsx.join(", ")}`,
      });
    }
  }

  // E6 — PREVIEW_MODES registration when preview is mode-aware
  const isModeAware = /\(\s*\{[^}]*\bmode\b[^}]*\}\s*\)/.test(previewSrc);
  if (isModeAware && astroSrc) {
    const modesBlock = astroSrc.match(/PREVIEW_MODES\s*[:=][^{]*\{([^}]+)\}/s);
    const registered = modesBlock
      ? new Set([...modesBlock[1].matchAll(/["']?([\w-]+)["']?\s*:/g)].map((m) => m[1]))
      : new Set();
    if (!registered.has(name)) {
      errors.push({
        code: "E6",
        message: `preview is mode-aware but '${name}' is not registered in PREVIEW_MODES at [id].astro`,
      });
    }
  }

  // E7 — PREVIEW_SIZES coherent with sizes accepted by component
  if (astroSrc && tsxSrc) {
    const sizesBlock = astroSrc.match(/PREVIEW_SIZES\s*[:=][^{]*\{([^}]+)\}/s);
    if (sizesBlock) {
      const entry = new RegExp(`["']?${name}["']?\\s*:\\s*\\[([^\\]]+)\\]`).exec(sizesBlock[1]);
      if (entry) {
        const registered = [...entry[1].matchAll(/["']([\w-]+)["']/g)].map((m) => m[1]);
        const tsxSizesMatches = [...tsxSrc.matchAll(/size:\s*\{([\s\S]*?)\n\s*\}/g)];
        const tsxSizes = tsxSizesMatches.flatMap((m) =>
          [...m[1].matchAll(/(?:^|\n)\s*(["']?)([\w-]+)\1\s*:/g)].map((x) => x[2]),
        );
        const orphan = registered.filter((s) => tsxSizes.length > 0 && !tsxSizes.includes(s));
        if (orphan.length > 0) {
          errors.push({
            code: "E7",
            message: `PREVIEW_SIZES['${name}'] has sizes not in .tsx cva(): ${orphan.join(", ")}`,
          });
        }
      }
    }
  }

  // W1 — meta lists too short
  if (metaSrc) {
    const countItems = (key) => {
      const m = metaSrc.match(new RegExp(`${key}\\s*:\\s*\\[([^\\]]*)\\]`, "s"));
      if (!m) return 0;
      return [...m[1].matchAll(/["'][^"']+["']|`[^`]+`/g)].length;
    };
    if (countItems("accessibility") < 3) warnings.push({ code: "W1", message: `meta.accessibility has fewer than 3 items` });
    if (countItems("dos") < 3) warnings.push({ code: "W1", message: `meta.dos has fewer than 3 items` });
    if (countItems("donts") < 2) warnings.push({ code: "W1", message: `meta.donts has fewer than 2 items` });
  }

  // W2 — description in CAPSLOCK heuristic
  if (metaSrc) {
    const descMatch = metaSrc.match(/description\s*:\s*["'`]([^"'`]+)["'`]/);
    if (descMatch) {
      const desc = descMatch[1];
      const letters = desc.replace(/[^a-zA-ZÀ-ÿ]/g, "");
      if (letters.length > 5 && letters === letters.toUpperCase()) {
        warnings.push({ code: "W2", message: `meta.description appears to be in CAPSLOCK` });
      }
    }
  }

  // W5 — debug leftover
  const todoMatches = [...previewSrc.matchAll(/\/\/\s*TODO\b/g)];
  if (todoMatches.length > 0) warnings.push({ code: "W5", message: `${todoMatches.length} TODO comment(s) left in preview` });
  const logMatches = [...previewSrc.matchAll(/console\.log\s*\(/g)];
  if (logMatches.length > 0) warnings.push({ code: "W5", message: `${logMatches.length} console.log(s) left in preview` });

  // W4 — semantic axis pattern divergence
  if (tsxSrc && registry) {
    const cvaMatch = tsxSrc.match(/cva\s*\([^,]+,\s*\{[\s\S]*?variants:\s*\{[\s\S]*?variant:\s*\{([\s\S]*?)\}\s*[,}]/);
    const variantNames = cvaMatch
      ? [...cvaMatch[1].matchAll(/(?:^|[\n,{])\s*(["']?)([\w-]+)\1\s*:/g)].map((m) => m[2])
      : [];
    const semanticPresent = variantNames.some((v) => SEMANTIC_AXIS.has(v));
    const hasStatusVariant = variantNames.includes("status");
    const hasTone = /tone\??:/.test(tsxSrc) || /tone\s*=/.test(tsxSrc);

    let detectedPattern = null;
    if (semanticPresent) detectedPattern = "A_flat";
    else if (hasStatusVariant && hasTone) detectedPattern = "B_compound";

    if (detectedPattern) {
      const countA = registry.patterns.A_flat.components.length;
      const countB = registry.patterns.B_compound.components.length;
      const majority = countA > countB ? "A_flat" : countB > countA ? "B_compound" : null;
      const inRegistry =
        registry.patterns.A_flat.components.includes(name) ||
        registry.patterns.B_compound.components.includes(name);

      if (majority && detectedPattern !== majority && !inRegistry) {
        warnings.push({
          code: "W4",
          message: `semantic-axis pattern '${detectedPattern}' diverges from registry majority '${majority}' — halt and ask before documenting`,
        });
      }
    }
  }
}

async function listAllComponents(dir) {
  const entries = await readdir(dir);
  const names = new Set();
  for (const e of entries) {
    if (e.endsWith(".preview.tsx")) continue;
    if (e.endsWith(".meta.ts")) continue;
    if (e.endsWith(".states-preview.tsx")) continue;
    const m = e.match(/^([\w-]+)\.tsx$/);
    if (m) names.add(m[1]);
  }
  return [...names].sort();
}

function printHuman(results, errorCount, warningCount) {
  for (const r of results) {
    const mark = r.errors.length > 0 ? "✗" : r.warnings.length > 0 ? "⚠" : "✓";
    console.log(
      `${mark} ${r.component.padEnd(28)} ${r.errors.length} error${r.errors.length === 1 ? "" : "s"}, ${r.warnings.length} warning${r.warnings.length === 1 ? "" : "s"}`,
    );
    for (const e of r.errors) console.log(`  ${e.code}: ${e.message}`);
    for (const w of r.warnings) console.log(`  ${w.code}: ${w.message}`);
  }
  console.log(
    `\nTotal: ${errorCount} error${errorCount === 1 ? "" : "s"}, ${warningCount} warning${warningCount === 1 ? "" : "s"} across ${results.length} components`,
  );
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { json: { type: "boolean" } },
    allowPositionals: true,
  });

  const dir = process.env.DS_COMPONENTS_DIR ?? DEFAULT_COMPONENTS_DIR;
  const astroPath = process.env.DS_ID_ASTRO_PATH ?? DEFAULT_ASTRO_PATH;

  const targets = positionals.length > 0 ? positionals : await listAllComponents(dir);

  const results = [];
  for (const name of targets) {
    results.push(await checkComponent(dir, name, astroPath));
  }

  const errorCount = results.reduce((s, r) => s + r.errors.length, 0);
  const warningCount = results.reduce((s, r) => s + r.warnings.length, 0);

  if (values.json) {
    console.log(
      JSON.stringify(
        { summary: { components: results.length, errors: errorCount, warnings: warningCount }, results },
        null,
        2,
      ),
    );
  } else {
    printHuman(results, errorCount, warningCount);
  }

  process.exit(errorCount > 0 ? 1 : 0);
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
