/**
 * @aira/eslint-config — local design-system rules
 *
 * Plugin with rules that enforce DS conventions:
 *   • aira/no-direct-tailwind-color — forbid bg-violet-500 etc; force tokens
 *   • aira/no-hex-inline           — forbid hex/rgb in className/style
 *   • aira/no-non-token-radius     — forbid rounded-[Npx]; force --radius-*
 *   • aira/component-pascal-case   — exports in .tsx must be PascalCase
 *
 * Apply in your eslint config:
 *
 *   import aira from "@aira/eslint-config/aira-rules.js";
 *   export default [
 *     ...,
 *     { plugins: { aira }, rules: {
 *       "aira/no-direct-tailwind-color": "error",
 *       "aira/no-hex-inline": "error",
 *       "aira/no-non-token-radius": "warn",
 *       "aira/component-pascal-case": "error",
 *     }},
 *   ];
 */

const TAILWIND_COLOR_FAMILIES = [
  "slate", "gray", "zinc", "neutral", "stone",
  "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal",
  "cyan", "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose",
];
const TAILWIND_COLOR_RE = new RegExp(
  `\\b(?:bg|text|border|ring|outline|fill|stroke|from|to|via|decoration|placeholder|accent|caret|divide)-(?:${TAILWIND_COLOR_FAMILIES.join(
    "|",
  )})-(?:50|100|200|300|400|500|600|700|800|900|950)\\b`,
);

const HEX_INLINE_RE = /(?:bg|text|border|ring|fill|stroke|from|to|via)-\[#[0-9a-fA-F]{3,8}\]/;
const ARBITRARY_COLOR_RE = /(?:bg|text|border|ring|fill|stroke)-\[(?:rgb|rgba|hsl|hsla|oklch)\(/;
const NON_TOKEN_RADIUS_RE = /\brounded(?:-[trbl]+)?-\[(?:\d+(?:\.\d+)?(?:px|rem|em)|0)\]/;

function extractStringLiterals(node) {
  if (!node) return [];
  if (node.type === "Literal" && typeof node.value === "string") return [node.value];
  if (node.type === "TemplateLiteral") return node.quasis.map((q) => q.value.cooked);
  if (node.type === "JSXExpressionContainer") return extractStringLiterals(node.expression);
  if (node.type === "ConditionalExpression") {
    return [...extractStringLiterals(node.consequent), ...extractStringLiterals(node.alternate)];
  }
  if (node.type === "LogicalExpression") {
    return [...extractStringLiterals(node.left), ...extractStringLiterals(node.right)];
  }
  if (node.type === "CallExpression") {
    return node.arguments.flatMap(extractStringLiterals);
  }
  return [];
}

const noDirectTailwindColor = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Forbid Tailwind palette colors (bg-violet-500, text-red-600, etc). Use DS tokens (bg-primary, text-destructive, …) instead.",
    },
    schema: [],
    messages: {
      bad: "Tailwind palette color '{{cls}}' is forbidden. Use a DS token (bg-primary, text-foreground, bg-secondary/10, etc).",
    },
  },
  create(context) {
    function check(value, node) {
      if (!value) return;
      const m = value.match(TAILWIND_COLOR_RE);
      if (m) context.report({ node, messageId: "bad", data: { cls: m[0] } });
    }
    return {
      JSXAttribute(node) {
        if (node.name?.name !== "className" && node.name?.name !== "class") return;
        for (const v of extractStringLiterals(node.value)) check(v, node);
      },
    };
  },
};

const noHexInline = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Forbid hex/rgb/oklch literals in className arbitrary values or inline styles. Use DS tokens.",
    },
    schema: [],
    messages: {
      hex: "Hex/arbitrary color '{{cls}}' is forbidden. Use a DS token (bg-primary, var(--token)).",
      style: "Inline color in 'style' is forbidden. Use a DS token via className.",
    },
  },
  create(context) {
    function check(value, node) {
      if (!value) return;
      const hex = value.match(HEX_INLINE_RE);
      if (hex) context.report({ node, messageId: "hex", data: { cls: hex[0] } });
      const arb = value.match(ARBITRARY_COLOR_RE);
      if (arb) context.report({ node, messageId: "hex", data: { cls: arb[0] } });
    }
    return {
      JSXAttribute(node) {
        const name = node.name?.name;
        if (name === "className" || name === "class") {
          for (const v of extractStringLiterals(node.value)) check(v, node);
        }
        if (name === "style" && node.value?.type === "JSXExpressionContainer") {
          const expr = node.value.expression;
          if (expr?.type === "ObjectExpression") {
            for (const prop of expr.properties) {
              if (
                prop.type === "Property" &&
                prop.value?.type === "Literal" &&
                typeof prop.value.value === "string"
              ) {
                const v = prop.value.value;
                if (/#[0-9a-fA-F]{3,8}|rgb\(|rgba\(|hsl\(|hsla\(|oklch\(/.test(v)) {
                  context.report({ node: prop, messageId: "style" });
                }
              }
            }
          }
        }
      },
    };
  },
};

const noNonTokenRadius = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Forbid arbitrary radius values (rounded-[4px]). Use DS tokens (rounded-md, rounded-[var(--radius-button-sm)]).",
    },
    schema: [],
    messages: {
      bad: "Arbitrary radius '{{cls}}' is forbidden. Use a DS token (--radius-xs, --radius-md, --radius-button-*, --radius-full).",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name?.name !== "className" && node.name?.name !== "class") return;
        for (const v of extractStringLiterals(node.value)) {
          if (!v) continue;
          const m = v.match(NON_TOKEN_RADIUS_RE);
          if (m) context.report({ node, messageId: "bad", data: { cls: m[0] } });
        }
      },
    };
  },
};

const componentPascalCase = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Exported components in .tsx files must be PascalCase (React + DS convention).",
    },
    schema: [],
    messages: {
      bad: "Exported component '{{name}}' is not PascalCase. Rename to '{{suggested}}'.",
    },
  },
  create(context) {
    const filename = context.getFilename?.() || context.filename || "";
    if (!filename.endsWith(".tsx")) return {};
    function isPascal(name) {
      return /^[A-Z][A-Za-z0-9]*$/.test(name);
    }
    function suggest(name) {
      return name.replace(/(^|[-_])([a-z])/g, (_, __, c) => c.toUpperCase());
    }
    function checkName(name, node) {
      if (!name) return;
      // Skip hooks (start with "use") and obvious non-components (lowercase camelCase).
      if (/^use[A-Z]/.test(name)) return;
      if (!/^[A-Za-z]/.test(name)) return;
      if (!isPascal(name)) {
        context.report({
          node,
          messageId: "bad",
          data: { name, suggested: suggest(name) },
        });
      }
    }
    return {
      ExportNamedDeclaration(node) {
        if (node.declaration?.type === "FunctionDeclaration") {
          checkName(node.declaration.id?.name, node);
        }
        if (node.declaration?.type === "VariableDeclaration") {
          for (const d of node.declaration.declarations) {
            // Only flag if it looks like a component (returns JSX / arrow fn).
            const init = d.init;
            if (
              init &&
              (init.type === "ArrowFunctionExpression" ||
                init.type === "FunctionExpression")
            ) {
              checkName(d.id?.name, d);
            }
          }
        }
      },
      ExportDefaultDeclaration(node) {
        const decl = node.declaration;
        if (decl?.type === "FunctionDeclaration") checkName(decl.id?.name, node);
      },
    };
  },
};

export default {
  meta: { name: "aira", version: "0.1.0" },
  rules: {
    "no-direct-tailwind-color": noDirectTailwindColor,
    "no-hex-inline": noHexInline,
    "no-non-token-radius": noNonTokenRadius,
    "component-pascal-case": componentPascalCase,
  },
};
