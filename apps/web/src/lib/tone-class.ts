// Mapas centralizados de classes Tailwind para tones (success/warning/
// destructive/info/neutral). Single source of truth para sinalização de
// status/severidade no flow admin (Dashboard, Uso global, drill-in de tenant).
//
// Status da migração para tokens DS (2026-05-13):
//   - success  → `--success` (token OK, L=51.8% light bate com emerald-700).
//   - destructive → `--destructive` (já era token).
//   - neutral  → `--muted` / `--muted-foreground` (já era token).
//   - warning  → ainda `amber-*` direto. `--warning` light está L=76.5% e
//     fica lavado contra surfaces. Migrar quando o DS reduzir pra ~L=55%.
//   - info     → ainda `sky-*` direto. DS não expõe `--info` ainda.
//
// TODO(DS):
//   1. Reduzir `--warning` light para L≈55% (chroma ~0.18, hue 70).
//   2. Criar token `--info` (sky-* equivalente).
//   3. Trocar `amber-*` → `text-warning`/`bg-warning/N` e `sky-*` → `text-info`
//      depois de revisão visual cross-DS (Alert.warning, Toggle.tone="warning",
//      ToggleStatus.tone="warning").

export type Tone = 'success' | 'warning' | 'destructive' | 'info' | 'neutral';

/** Surface (bg + text) — para badges/chips de status. */
export const toneSurface: Record<Tone, string> = {
  success: 'bg-success/10 text-success',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  destructive: 'bg-destructive/10 text-destructive',
  info: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  neutral: 'bg-muted text-muted-foreground',
};

/** Hover do surface — clicáveis (botões, toggles). */
export const toneSurfaceHover: Record<Tone, string> = {
  success: 'hover:bg-success/20',
  warning: 'hover:bg-amber-500/20',
  destructive: 'hover:bg-destructive/15',
  info: 'hover:bg-sky-500/20',
  neutral: 'hover:bg-muted',
};

/** Group-hover do surface — para wrappers que reagem ao hover do parent. */
export const toneSurfaceGroupHover: Record<Tone, string> = {
  success: 'group-hover:bg-success/20',
  warning: 'group-hover:bg-amber-500/20',
  destructive: 'group-hover:bg-destructive/15',
  info: 'group-hover:bg-sky-500/20',
  neutral: 'group-hover:bg-muted',
};

/** Border 30% do tone — para outline em estados ativos. */
export const toneBorder: Record<Tone, string> = {
  success: 'border-success/30',
  warning: 'border-amber-500/30',
  destructive: 'border-destructive/30',
  info: 'border-sky-500/30',
  neutral: 'border-border',
};

/** Texto puro — ícones, números coloridos, valores negativos. */
export const toneText: Record<Tone, string> = {
  success: 'text-success',
  warning: 'text-amber-600 dark:text-amber-400',
  destructive: 'text-destructive',
  info: 'text-sky-600 dark:text-sky-400',
  neutral: 'text-muted-foreground',
};
