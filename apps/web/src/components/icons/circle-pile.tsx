import { createLucideIcon } from "lucide-react";

/**
 * circle-pile — ícone oficial de squad no lucide (categoria Shapes, adicionado
 * na v0.557.0). O projeto ainda fixa lucide-react@0.487.0, então replicamos a
 * geometria exata do ícone via `createLucideIcon`. O resultado é um drop-in:
 * mesma API e mesmas props (className, size, strokeWidth…) de qualquer ícone
 * lucide-react. Fonte: https://lucide.dev/icons/circle-pile
 */
export const CirclePile = createLucideIcon("circle-pile", [
  ["circle", { cx: "12", cy: "19", r: "2", key: "cp1" }],
  ["circle", { cx: "12", cy: "5", r: "2", key: "cp2" }],
  ["circle", { cx: "16", cy: "12", r: "2", key: "cp3" }],
  ["circle", { cx: "20", cy: "19", r: "2", key: "cp4" }],
  ["circle", { cx: "4", cy: "19", r: "2", key: "cp5" }],
  ["circle", { cx: "8", cy: "12", r: "2", key: "cp6" }],
]);

export default CirclePile;
