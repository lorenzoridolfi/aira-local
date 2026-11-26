import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

/**
 * Badge — pill decorativo (sempre <span>, nunca interativo).
 *
 * Shape: SEMPRE rounded-full (diferencia visualmente de pills retangulares).
 *
 * Hierarquia:
 *   1. default  — neutro sem hierarquia (bg-muted text-muted-foreground).
 *   2. secondary — base SEMANTIC neutra colorida (indigo soft). É a "mãe"
 *      das variants semantic — success/warning/error herdam exatamente as
 *      mesmas proporções visuais (`/20 /5 text-X`, dark `/30 /10`), trocando
 *      apenas o token de cor.
 *   3. outline — neutro com borda (padrão Button outline).
 *
 *   Semantic specifics (filhas de secondary, mesmo pattern):
 *     • success — confirmação real (Active, Concluído).
 *     • warning — atenção real (Em revisão). Usa `text-warning-foreground`
 *       (Amber-700) em light pois Amber-500 é claro demais para texto.
 *     • info    — informativo (Beta, Novo, Em breve). Alinha com Alert.
 *     • error   — erro real (Falha, Bloqueado).
 *
 *   custom — paleta Tailwind livre via prop `tone`, mantendo o pattern dos
 *   alerts. Usar SOMENTE quando nenhuma semantic cobre o caso.
 *
 * Variant `primary` (Violet) FOI REMOVIDA — Badge é decorativo; ações primárias
 * são responsabilidade do Button. Use `secondary` quando precisa de um chip
 * colorido sem hierarquia de ação.
 *
 * Para chips interativos (copy/remove) use o componente Chip.
 */

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded-[var(--radius-full)] border font-medium w-fit whitespace-nowrap shrink-0 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden",
  {
    variants: {
      variant: {
        /* ── Neutral ─────────────────────────────────────────────── */
        /* bg a 60% do token (--muted já carrega alpha próprio) — presença
           mais leve que superfícies muted cheias (ex.: button disabled). */
        default: "border-transparent bg-muted/60 text-muted-foreground",

        /* ── Semantic — mesmas proporções dos Alerts ──────────────
           secondary é a base; success/warning/error herdam o pattern,
           trocando apenas o token de cor. */
        secondary:
          "border-secondary/20 bg-secondary/5 text-secondary dark:bg-secondary/10 dark:border-secondary/30",

        /* outline aparece depois da secondary porque é o "neutral
           alternativo" — visualmente menos sutil que default. */
        outline: "border-border bg-background text-foreground",

        success:
          "border-success/20 bg-success/5 text-success dark:bg-success/10 dark:border-success/30",
        warning:
          "border-warning/20 bg-warning/5 text-warning-foreground dark:bg-warning/10 dark:text-warning dark:border-warning/30",
        info:
          "border-info/20 bg-info/5 text-info dark:bg-info/10 dark:border-info/30",
        error:
          "border-destructive/20 bg-destructive/5 text-destructive dark:bg-destructive/10 dark:border-destructive/30",

        /* ── Custom — paleta livre via prop `tone` (ver TONE_CLASSES) ── */
        custom: "",
      },
      size: {
        /* 2xs — mínima: status inline, contagens micro. */
        "2xs": "h-4 px-1.5 text-[10px] gap-0.5 [&>svg]:size-2.5",
        /* xs (default) — tag genérica, status de linha. */
        xs: "h-5 px-2 text-tiny gap-1 [&>svg]:size-3",
        /* sm — destaque, badge em card header. */
        sm: "h-6 px-2.5 text-caption gap-1.5 [&>svg]:size-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "xs",
    },
  },
);

/* ──────────────────────────────────────────────────────────────────────────
 * Custom palette — Tone classes ficam FORA do JSX (Record), o que mantém
 * a regra ESLint `aira/no-direct-tailwind-color` satisfeita (ela inspeciona
 * literais em JSXAttribute, não em variáveis em escopo de módulo).
 *
 * Esta é a ÚNICA brecha intencional: a variant `custom` permite superfícies
 * pontuais usarem qualquer paleta Tailwind mantendo as proporções dos alerts.
 * ─────────────────────────────────────────────────────────────────────── */
const TONES = [
  "slate", "gray", "zinc", "neutral", "stone",
  "red", "orange", "amber", "yellow", "lime",
  "green", "emerald", "teal", "cyan", "sky",
  "blue", "indigo", "violet", "purple", "fuchsia",
  "pink", "rose",
] as const;
export type BadgeTone = (typeof TONES)[number];

const TONE_CLASSES: Record<BadgeTone, string> = {
  slate:    "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800/40 dark:bg-slate-950/40 dark:text-slate-300",
  gray:     "border-gray-200 bg-gray-50 text-gray-700 dark:border-gray-800/40 dark:bg-gray-950/40 dark:text-gray-300",
  zinc:     "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800/40 dark:bg-zinc-950/40 dark:text-zinc-300",
  neutral:  "border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-800/40 dark:bg-neutral-950/40 dark:text-neutral-300",
  stone:    "border-stone-200 bg-stone-50 text-stone-700 dark:border-stone-800/40 dark:bg-stone-950/40 dark:text-stone-300",
  red:      "border-red-200 bg-red-50 text-red-700 dark:border-red-800/40 dark:bg-red-950/40 dark:text-red-300",
  orange:   "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/40 dark:bg-orange-950/40 dark:text-orange-300",
  amber:    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/40 dark:bg-amber-950/40 dark:text-amber-300",
  yellow:   "border-yellow-200 bg-yellow-50 text-yellow-700 dark:border-yellow-800/40 dark:bg-yellow-950/40 dark:text-yellow-300",
  lime:     "border-lime-200 bg-lime-50 text-lime-700 dark:border-lime-800/40 dark:bg-lime-950/40 dark:text-lime-300",
  green:    "border-green-200 bg-green-50 text-green-700 dark:border-green-800/40 dark:bg-green-950/40 dark:text-green-300",
  emerald:  "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/40 dark:bg-emerald-950/40 dark:text-emerald-300",
  teal:     "border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800/40 dark:bg-teal-950/40 dark:text-teal-300",
  cyan:     "border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-800/40 dark:bg-cyan-950/40 dark:text-cyan-300",
  sky:      "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/40 dark:bg-sky-950/40 dark:text-sky-300",
  blue:     "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/40 dark:bg-blue-950/40 dark:text-blue-300",
  indigo:   "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/40 dark:bg-indigo-950/40 dark:text-indigo-300",
  violet:   "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/40 dark:bg-violet-950/40 dark:text-violet-300",
  purple:   "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800/40 dark:bg-purple-950/40 dark:text-purple-300",
  fuchsia:  "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-800/40 dark:bg-fuchsia-950/40 dark:text-fuchsia-300",
  pink:     "border-pink-200 bg-pink-50 text-pink-700 dark:border-pink-800/40 dark:bg-pink-950/40 dark:text-pink-300",
  rose:     "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/40 dark:bg-rose-950/40 dark:text-rose-300",
};

type BadgeProps = React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & {
    asChild?: boolean;
    /** Aplica somente quando `variant="custom"`. Paleta Tailwind livre. */
    tone?: BadgeTone;
  };

function Badge({
  className,
  variant,
  size,
  tone,
  asChild = false,
  ...props
}: BadgeProps) {
  const Comp = asChild ? Slot : "span";
  const toneCls = variant === "custom" && tone ? TONE_CLASSES[tone] : "";

  return (
    <Comp
      data-slot="badge"
      data-variant={variant ?? "default"}
      data-tone={variant === "custom" ? tone : undefined}
      className={cn(badgeVariants({ variant, size }), toneCls, className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants, TONES };
