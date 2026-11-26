import { createLucideIcon } from "lucide-react";

/**
 * pencil-sparkles — ícone lucide que só existe em versões do `lucide-react`
 * mais novas que o ^0.487.0 fixado no projeto, então
 * `import { PencilSparkles } from "lucide-react"` resolve para `undefined`.
 * Mesma técnica do astroid: replica a geometria exata via `createLucideIcon`
 * até o projeto atualizar a lib.
 * Fonte: https://lucide.dev/icons/pencil-sparkles
 */
export const PencilSparkles = createLucideIcon("pencil-sparkles", [
  ["path", { d: "M10 3H8", key: "spark-top-h" }],
  ["path", { d: "m15.007 5.008 3.987 3.986", key: "pencil-ferrule" }],
  ["path", { d: "M20 15v4", key: "spark-bottom-v" }],
  [
    "path",
    {
      d: "M21.174 6.813a2.82 2.82 0 0 0-3.986-3.987L3.842 16.175a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
      key: "pencil-body",
    },
  ],
  ["path", { d: "M22 17h-4", key: "spark-bottom-h" }],
  ["path", { d: "M4 5v4", key: "spark-left-v" }],
  ["path", { d: "M6 7H2", key: "spark-left-h" }],
  ["path", { d: "M9 2v2", key: "spark-top-v" }],
]);

export default PencilSparkles;
