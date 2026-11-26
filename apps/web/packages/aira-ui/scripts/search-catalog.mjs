#!/usr/bin/env node
/**
 * search-catalog.mjs
 *
 * Searches @aira/ui catalog (components + patterns) by name, tag, description,
 * or exported symbol. Use BEFORE creating a new component to avoid duplication.
 *
 * Usage:
 *   pnpm --filter @aira/ui aira:search chip
 *   pnpm --filter @aira/ui aira:search "tag remove"
 *   pnpm --filter @aira/ui aira:search Button --json
 *   pnpm --filter @aira/ui aira:search --min-score 3
 *
 * Output: ranked list with id, category, route, matched fields.
 */

import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve, basename } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, "..");
const COMPONENTS_DIR = resolve(PKG_ROOT, "src/components");
const PATTERNS_DIR = resolve(PKG_ROOT, "src/patterns");

// ── CLI args ──────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const minScoreIdx = args.indexOf("--min-score");
const minScore = minScoreIdx >= 0 ? Number(args[minScoreIdx + 1]) : 1;
// Accept both `aira:search chip badge` and `aira:search "chip badge"` —
// quoted strings get split on whitespace so multi-term OR works either way.
const queries = args
  .filter(
    (a, i) =>
      !a.startsWith("--") &&
      (minScoreIdx < 0 || (i !== minScoreIdx && i !== minScoreIdx + 1)),
  )
  .flatMap((s) => s.split(/\s+/).filter(Boolean));

if (queries.length === 0) {
  console.error('Usage: aira:search <term> [<term>...] [--json] [--min-score N]');
  console.error('Tip: termos são OR — qualquer um que casar adiciona score.');
  process.exit(1);
}

// ── Regex extractors (avoid TS runtime; parse string fields directly) ─────
function pickString(field, src) {
  const re = new RegExp(`${field}\\s*:\\s*["'\`]([^"'\`]+)["'\`]`);
  const m = src.match(re);
  return m ? m[1] : "";
}
function pickStringArray(field, src) {
  const re = new RegExp(`${field}\\s*:\\s*\\[([^\\]]*)\\]`);
  const m = src.match(re);
  if (!m) return [];
  return [...m[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((mm) => mm[1]);
}

async function loadDir(dir, category) {
  let files = [];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const f of files) {
    if (!f.endsWith(".meta.ts")) continue;
    const id = f.replace(/\.meta\.ts$/, "");
    const raw = await readFile(resolve(dir, f), "utf8");
    out.push({
      id,
      category,
      route: `/docs/${category}/${id}`,
      name: pickString("name", raw),
      description: pickString("description", raw),
      tags: pickStringArray("tags", raw),
      exports: pickStringArray("exports", raw),
      cssClasses: pickStringArray("cssClasses", raw),
    });
  }
  return out;
}

const entries = [
  ...(await loadDir(COMPONENTS_DIR, "components")),
  ...(await loadDir(PATTERNS_DIR, "patterns")),
];

// ── Scoring ───────────────────────────────────────────────────────────────
const FIELD_WEIGHT = {
  name: 6,
  exports: 5,
  id: 4,
  tags: 3,
  cssClasses: 2,
  description: 1,
};

function scoreEntry(entry, terms) {
  let total = 0;
  const matched = new Set();
  const hay = {
    name: entry.name.toLowerCase(),
    id: entry.id.toLowerCase(),
    exports: entry.exports.map((s) => s.toLowerCase()),
    tags: entry.tags.map((s) => s.toLowerCase()),
    cssClasses: entry.cssClasses.map((s) => s.toLowerCase()),
    description: entry.description.toLowerCase(),
  };
  for (const term of terms) {
    const t = term.toLowerCase();
    for (const [field, weight] of Object.entries(FIELD_WEIGHT)) {
      const value = hay[field];
      if (!value) continue;
      const hit = Array.isArray(value)
        ? value.some((v) => v.includes(t))
        : value.includes(t);
      if (hit) {
        total += weight;
        matched.add(field);
      }
    }
  }
  return { score: total, matched: [...matched] };
}

const results = entries
  .map((e) => ({ ...e, ...scoreEntry(e, queries) }))
  .filter((r) => r.score >= minScore)
  .sort((a, b) => b.score - a.score);

// ── Output ────────────────────────────────────────────────────────────────
if (jsonMode) {
  console.log(
    JSON.stringify(
      results.map((r) => ({
        id: r.id,
        category: r.category,
        route: r.route,
        name: r.name,
        score: r.score,
        matched: r.matched,
        exports: r.exports,
      })),
      null,
      2,
    ),
  );
  process.exit(0);
}

if (results.length === 0) {
  console.log(
    `\nNo matches for: ${queries.map((q) => `"${q}"`).join(", ")}\n`,
  );
  console.log("→ This means you likely CAN create a new component.");
  console.log("  Before doing so, double-check by searching tags/synonyms.\n");
  process.exit(0);
}

console.log(
  `\nFound ${results.length} match${results.length === 1 ? "" : "es"} for: ${queries
    .map((q) => `"${q}"`)
    .join(", ")}\n`,
);

for (const r of results.slice(0, 15)) {
  const bar = "█".repeat(Math.min(r.score, 20));
  console.log(`  ${bar.padEnd(20, " ")} ${r.score.toString().padStart(2)}  ${r.name} (${r.category}/${r.id})`);
  if (r.matched.length) {
    console.log(`                          matched: ${r.matched.join(", ")}`);
  }
  if (r.exports.length) {
    console.log(`                          exports: ${r.exports.slice(0, 4).join(", ")}${r.exports.length > 4 ? ", …" : ""}`);
  }
  console.log(`                          docs:    http://localhost:5811${r.route}`);
  console.log();
}

if (results.length > 15) {
  console.log(`  … and ${results.length - 15} more. Use --json to see all.\n`);
}

console.log("→ REUSE existing component (extend via variant if needed) before creating a new one.\n");
