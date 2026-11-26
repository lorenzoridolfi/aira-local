/**
 * Paleta compartilhada entre charts da feature `research`.
 * Extraída de ResearchDashboard.tsx para permitir reuso em DimensionChart
 * e blocos (Demograficos/Contextuais/Comportamentais).
 */
export const CHART_COLORS = [
  "oklch(70.7% 0.165 254.6)", // indigo-300
  "oklch(76.5% 0.107 176.7)", // teal-300
  "oklch(71.1% 0.172 292.4)", // violet-300
  "oklch(82.7% 0.148 75.4)",  // amber-300
  "oklch(66.7% 0.195 265.2)", // indigo-400
] as const;
