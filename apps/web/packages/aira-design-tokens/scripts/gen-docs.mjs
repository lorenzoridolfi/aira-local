#!/usr/bin/env node
/**
 * gen-docs.mjs
 *
 * Reads css/variables.css (source of truth for runtime values) + tokens.json
 * (source of truth for metadata: descriptions, brand colors, spacing,
 * animations) and regenerates marked sections in README.md.
 *
 * Marker format in .md files:
 *   <!-- gen:<section-key>:start -->
 *   ...generated content (will be overwritten)...
 *   <!-- gen:<section-key>:end -->
 *
 * Section keys supported:
 *   colors:semantic, colors:source, colors:chart, colors:sidebar,
 *   colors:brand, typography:family, typography:scale,
 *   typography:lineheight, typography:letterspacing,
 *   spacing, radius, animations:transition
 *
 * Run: pnpm --filter @aira/design-tokens gen:docs
 */

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// ── Load sources ──────────────────────────────────────────────────────────
const tokens = JSON.parse(await readFile(resolve(ROOT, "tokens.json"), "utf8"));
const variablesCss = await readFile(resolve(ROOT, "css/variables.css"), "utf8");

// ── Helpers ───────────────────────────────────────────────────────────────
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function parseCssVars(css) {
  const result = { light: new Map(), dark: new Map() };
  for (const [mode, selector] of [["light", ":root"], ["dark", ".dark"]]) {
    const re = new RegExp(`${escRe(selector)}\\s*\\{([\\s\\S]*?)\\n\\}`, "m");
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

const cssVars = parseCssVars(variablesCss);

function descFor(key) {
  return (
    tokens?.color?.light?.[key]?.$description ??
    tokens?.color?.dark?.[key]?.$description ??
    ""
  );
}

function row(cells) {
  return "| " + cells.map((c) => (c ?? "")).join(" | ") + " |";
}

function table(headers, rows) {
  const sep = row(headers.map(() => "---"));
  return [row(headers), sep, ...rows].join("\n");
}

// ── Section builders ──────────────────────────────────────────────────────
const SEMANTIC_ORDER = [
  "background", "foreground",
  "card", "card-foreground",
  "popover", "popover-foreground",
  "primary", "primary-foreground", "primary-hover",
  "secondary", "secondary-foreground",
  "muted", "muted-foreground",
  "accent", "accent-foreground",
  "destructive", "destructive-foreground",
  "success", "success-foreground",
  "warning", "warning-foreground",
  "info", "info-foreground",
  "border", "input", "ring",
  "shimmer-highlight",
];

function buildSemantic() {
  const rows = SEMANTIC_ORDER.filter((k) => cssVars.light.has(k)).map((k) => {
    const light = cssVars.light.get(k);
    const dark = cssVars.dark.get(k) ?? light;
    const same = light === dark ? " _(same)_" : "";
    return row([
      "`--" + k + "`",
      "`" + light + "`",
      "`" + dark + "`" + same,
      descFor(k),
    ]);
  });
  return table(["Token", "Light", "Dark", "Description"], rows);
}

function buildPrefix(prefix, withDesc = false) {
  const keys = [...cssVars.light.keys()].filter((k) => k.startsWith(prefix));
  const headers = withDesc
    ? ["Token", "Light", "Dark", "Description"]
    : ["Token", "Light", "Dark"];
  const rows = keys.map((k) => {
    const light = cssVars.light.get(k);
    const dark = cssVars.dark.get(k) ?? light;
    const cells = ["`--" + k + "`", "`" + light + "`", "`" + dark + "`"];
    if (withDesc) cells.push(descFor(k));
    return row(cells);
  });
  return table(headers, rows);
}

function buildBrand() {
  const brand = tokens.color?.brand ?? {};
  const rows = [];
  if (brand["aira-pink"]) {
    rows.push(row([
      "`--aira-pink`",
      "`" + brand["aira-pink"].$value + "`",
      brand["aira-pink"].$description ?? "",
    ]));
  }
  const space = brand["space-colors"] ?? {};
  for (const [k, v] of Object.entries(space)) {
    if (k.startsWith("$")) continue;
    rows.push(row(["`" + k + "`", "`" + v.$value + "`", "Space color"]));
  }
  return table(["Token", "Value", "Description"], rows);
}

function buildFontFamilies() {
  const ff = tokens.typography?.fontFamily ?? {};
  const rows = [];
  for (const [k, v] of Object.entries(ff)) {
    if (k.startsWith("$")) continue;
    rows.push(row(["`" + k + "`", "`" + v.$value + "`", v.$description ?? ""]));
  }
  return table(["Family", "Value", "Use"], rows);
}

const FONT_SIZE_DESC = {
  "text-h1": "Title (DM Sans 600)",
  "text-h2": "Section title (DM Sans 600)",
  "text-h3": "Subtitle (DM Sans 600)",
  "text-h4": "Card title (Inter 600)",
  "text-h5": "Modal/feature title (Inter 600)",
  "text-h6": "Section title in cards (Inter 600)",
  "text-body": "Default body text (Inter 400)",
  "text-small": "Buttons, labels (Inter 500)",
  "text-caption": "Annotations (Inter 400)",
  "text-tiny": "Micro text (Inter 500, 0.05em)",
};

function buildTypographyScale() {
  const keys = [...cssVars.light.keys()].filter((k) => k.startsWith("text-"));
  const rows = keys.map((k) => {
    const v = cssVars.light.get(k);
    return row(["`--" + k + "`", v, FONT_SIZE_DESC[k] ?? ""]);
  });
  return table(["Token", "Size", "Use"], rows);
}

function buildLineHeight() {
  const lh = tokens.typography?.lineHeight ?? {};
  const rows = [];
  for (const [k, v] of Object.entries(lh)) {
    if (k.startsWith("$")) continue;
    rows.push(row(["`" + k + "`", String(v.$value), v.$description ?? ""]));
  }
  return table(["Token", "Value", "Use"], rows);
}

function buildLetterSpacing() {
  const ls = tokens.typography?.letterSpacing ?? {};
  const rows = [];
  for (const [k, v] of Object.entries(ls)) {
    if (k.startsWith("$")) continue;
    rows.push(row(["`" + k + "`", "`" + v.$value + "`", v.$description ?? ""]));
  }
  return table(["Token", "Value", "Use"], rows);
}

function buildSpacing() {
  const sp = tokens.spacing ?? {};
  const rows = [];
  for (const [k, v] of Object.entries(sp)) {
    if (k.startsWith("$")) continue;
    rows.push(row([k, v.$value, "`p-" + k + "` `gap-" + k + "`"]));
  }
  return table(["Step", "Pixels", "Tailwind"], rows);
}

function buildRadius() {
  const keys = [...cssVars.light.keys()].filter((k) =>
    k === "radius" || k.startsWith("radius-")
  );
  const descMap = {};
  for (const [k, v] of Object.entries(tokens.radius ?? {})) {
    if (k.startsWith("$")) continue;
    const tokenKey = k === "default" ? "radius" : `radius-${k}`;
    descMap[tokenKey] = v.$description ?? "";
  }
  const rows = keys.map((k) => {
    const v = cssVars.light.get(k);
    return row(["`--" + k + "`", "`" + v + "`", descMap[k] ?? ""]);
  });
  return table(["Token", "Value", "Use"], rows);
}

function buildAnimationsTransition() {
  const t = tokens.animation?.transition ?? {};
  const rows = [];
  for (const [k, v] of Object.entries(t)) {
    if (k.startsWith("$")) continue;
    rows.push(row([k, v.$value, v.$description ?? ""]));
  }
  return table(["Speed", "Duration", "Use"], rows);
}

const SECTIONS = {
  "colors:semantic": buildSemantic,
  "colors:source": () => buildPrefix("source-", true),
  "colors:chart": () => buildPrefix("chart-"),
  "colors:sidebar": () => buildPrefix("sidebar-"),
  "colors:brand": buildBrand,
  "typography:family": buildFontFamilies,
  "typography:scale": buildTypographyScale,
  "typography:lineheight": buildLineHeight,
  "typography:letterspacing": buildLetterSpacing,
  "spacing": buildSpacing,
  "radius": buildRadius,
  "animations:transition": buildAnimationsTransition,
};

// ── Apply ─────────────────────────────────────────────────────────────────
const TARGETS = [resolve(ROOT, "README.md")];

async function applyMarkers(filePath) {
  const orig = await readFile(filePath, "utf8");
  let updated = orig;
  let touched = 0;
  let missing = [];

  for (const [key, build] of Object.entries(SECTIONS)) {
    const re = new RegExp(
      `(<!--\\s*gen:${escRe(key)}:start\\s*-->)([\\s\\S]*?)(<!--\\s*gen:${escRe(
        key,
      )}:end\\s*-->)`,
      "m",
    );
    if (!re.test(updated)) {
      missing.push(key);
      continue;
    }
    const block = build();
    updated = updated.replace(re, `$1\n${block}\n$3`);
    touched++;
  }

  if (updated !== orig) {
    await writeFile(filePath, updated);
    console.log(`✓ ${filePath} — ${touched} section(s) updated`);
  } else {
    console.log(`= ${filePath} — no changes`);
  }
  if (missing.length) {
    console.log(`  missing markers: ${missing.join(", ")}`);
  }
}

for (const t of TARGETS) {
  await applyMarkers(t);
}
