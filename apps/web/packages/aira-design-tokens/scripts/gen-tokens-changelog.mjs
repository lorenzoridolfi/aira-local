#!/usr/bin/env node
/**
 * gen-tokens-changelog.mjs
 *
 * Compares the current css/variables.css + tokens.json against a previous
 * git revision and appends an "Unreleased" entry to CHANGELOG.tokens.md
 * listing what changed (added / removed / modified) per mode (light/dark)
 * and per non-color category (typography, spacing, radius, animations).
 *
 * Usage:
 *   pnpm gen:tokens-changelog          # diff vs HEAD
 *   pnpm gen:tokens-changelog v2.1.0   # diff vs a specific tag/commit
 *
 * The "Unreleased" section is idempotent: re-running replaces its content
 * with the current diff (so you can iterate before publishing). When you
 * bump the version, rename "Unreleased" → "vX.Y.Z — YYYY-MM-DD" manually.
 */

import { readFile, writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, relative } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, "..");
const REPO_ROOT = execSync("git rev-parse --show-toplevel", {
  cwd: PKG_ROOT,
}).toString().trim();

const REV = process.argv[2] || "HEAD";

// ── Read current + previous ───────────────────────────────────────────────
async function readBoth(relPath) {
  const abs = resolve(PKG_ROOT, relPath);
  const current = (await readFile(abs, "utf8"));
  const repoRel = relative(REPO_ROOT, abs).replace(/\\/g, "/");
  let previous = "";
  try {
    previous = execSync(`git show ${REV}:${repoRel}`, {
      cwd: REPO_ROOT,
      stdio: ["ignore", "pipe", "ignore"],
    }).toString();
  } catch {
    previous = "";
  }
  return { current, previous };
}

const variablesIO = await readBoth("css/variables.css");
const tokensIO = await readBoth("tokens.json");

// ── Parsers ───────────────────────────────────────────────────────────────
function parseCssVars(css) {
  const result = { light: new Map(), dark: new Map() };
  if (!css) return result;
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [mode, sel] of [["light", ":root"], ["dark", ".dark"]]) {
    const re = new RegExp(`${escRe(sel)}\\s*\\{([\\s\\S]*?)\\n\\}`, "m");
    const m = css.match(re);
    if (!m) continue;
    const clean = m[1].replace(/\/\*[\s\S]*?\*\//g, "");
    const lineRe = /--([a-z0-9-]+)\s*:\s*([^;]+);/g;
    let lm;
    while ((lm = lineRe.exec(clean)) !== null) {
      result[mode].set(lm[1], lm[2].trim());
    }
  }
  return result;
}

function parseTokens(jsonStr) {
  if (!jsonStr) return null;
  try {
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

function flattenJsonTokens(obj, path = []) {
  const out = new Map();
  if (!obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("$")) continue;
    if (v && typeof v === "object" && "$value" in v) {
      out.set([...path, k].join("."), String(v.$value));
    } else if (v && typeof v === "object") {
      for (const [nk, nv] of flattenJsonTokens(v, [...path, k])) {
        out.set(nk, nv);
      }
    }
  }
  return out;
}

// ── Diff helpers ──────────────────────────────────────────────────────────
function diffMaps(prev, curr) {
  const added = [];
  const removed = [];
  const modified = [];
  for (const [k, v] of curr) {
    if (!prev.has(k)) added.push({ key: k, to: v });
    else if (prev.get(k) !== v) modified.push({ key: k, from: prev.get(k), to: v });
  }
  for (const [k, v] of prev) {
    if (!curr.has(k)) removed.push({ key: k, from: v });
  }
  return { added, removed, modified };
}

function renderDiffSection(title, diff, formatKey = (k) => "`--" + k + "`") {
  const lines = [];
  if (!diff.added.length && !diff.removed.length && !diff.modified.length) return "";
  lines.push(`### ${title}`);
  lines.push("");
  if (diff.added.length) {
    lines.push("**Added**");
    for (const { key, to } of diff.added) {
      lines.push(`- ${formatKey(key)}: \`${to}\``);
    }
    lines.push("");
  }
  if (diff.removed.length) {
    lines.push("**Removed**");
    for (const { key, from } of diff.removed) {
      lines.push(`- ${formatKey(key)}: ~~\`${from}\`~~`);
    }
    lines.push("");
  }
  if (diff.modified.length) {
    lines.push("**Modified**");
    for (const { key, from, to } of diff.modified) {
      lines.push(`- ${formatKey(key)}: \`${from}\` → \`${to}\``);
    }
    lines.push("");
  }
  return lines.join("\n");
}

// ── Compute diffs ─────────────────────────────────────────────────────────
const cssCur = parseCssVars(variablesIO.current);
const cssPrev = parseCssVars(variablesIO.previous);

const tokensCur = flattenJsonTokens(parseTokens(tokensIO.current));
const tokensPrev = flattenJsonTokens(parseTokens(tokensIO.previous));

const lightDiff = diffMaps(cssPrev.light, cssCur.light);
const darkDiff = diffMaps(cssPrev.dark, cssCur.dark);

// Exclude color tokens from json diff (already covered by css light/dark).
function isNonColorJsonKey(k) {
  return !k.startsWith("color.light.") && !k.startsWith("color.dark.");
}
const filteredCur = new Map([...tokensCur].filter(([k]) => isNonColorJsonKey(k)));
const filteredPrev = new Map([...tokensPrev].filter(([k]) => isNonColorJsonKey(k)));
const jsonDiff = diffMaps(filteredPrev, filteredCur);

const hasAny =
  lightDiff.added.length + lightDiff.removed.length + lightDiff.modified.length +
  darkDiff.added.length + darkDiff.removed.length + darkDiff.modified.length +
  jsonDiff.added.length + jsonDiff.removed.length + jsonDiff.modified.length > 0;

// ── Build entry ───────────────────────────────────────────────────────────
const today = new Date().toISOString().slice(0, 10);
const headerLine = `## [unreleased] — ${today} (vs \`${REV}\`)`;

let body = "";
if (!hasAny) {
  body = "_No token changes detected._\n";
} else {
  body =
    renderDiffSection("Colors (light)", lightDiff) +
    renderDiffSection("Colors (dark)", darkDiff) +
    renderDiffSection("Other (typography / spacing / radius / animations / brand)", jsonDiff, (k) => "`" + k + "`");
}

const entry = `${headerLine}\n\n${body}`.trimEnd() + "\n";

// ── Write CHANGELOG.tokens.md ─────────────────────────────────────────────
const TARGET = resolve(PKG_ROOT, "CHANGELOG.tokens.md");

let prevContent = "";
if (existsSync(TARGET)) {
  prevContent = await readFile(TARGET, "utf8");
}

const TITLE = "# Tokens Changelog\n\n" +
  "Generated by `scripts/gen-tokens-changelog.mjs`. Compares `css/variables.css` " +
  "+ `tokens.json` against a previous git revision. The `[unreleased]` section " +
  "is replaced on each run; rename it to `vX.Y.Z — YYYY-MM-DD` before publishing.\n\n";

let updated;
const unreleasedRe = /^## \[unreleased\][\s\S]*?(?=^## |\Z)/m;
if (prevContent.startsWith("# Tokens Changelog")) {
  if (unreleasedRe.test(prevContent)) {
    updated = prevContent.replace(unreleasedRe, entry + "\n");
  } else {
    // Insert under the title block.
    const insertAt = prevContent.indexOf("\n## ");
    if (insertAt === -1) {
      updated = prevContent.trimEnd() + "\n\n" + entry;
    } else {
      updated = prevContent.slice(0, insertAt) + "\n\n" + entry + prevContent.slice(insertAt);
    }
  }
} else {
  updated = TITLE + entry;
}

await writeFile(TARGET, updated);
console.log(`✓ ${TARGET} — ${hasAny ? "diff written" : "no changes (placeholder entry)"}`);
