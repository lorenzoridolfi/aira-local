import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"

import { cn } from "../lib/utils"

/**
 * AIRA DESIGN SYSTEM - BUTTON COMPONENT
 *
 * Rules (from DesignGuide.md):
 * - Primary: Violet-500 (Solid)
 * - Secondary: Indigo-10% (Background)
 * - Accent: Indigo-500 @ 10% (Hover states for Ghost/Outline)
 * - Radius: rounded-md (6px) - using var(--radius-button-md) = 8px for default
 *
 * Disabled state:
 * - Filled variants (default, destructive, success, secondary, outline, active):
 *   bg-muted + text-muted-foreground/50 — fundo neutro indica inatividade.
 * - Transparent variants (ghost, link, dashed, nav):
 *   mantém transparente, atenuação só no texto via text-muted-foreground/50.
 * - opacity-100 em todos (a atenuação vem da cor, não do alpha).
 *
 * aria-disabled (inativo, mas alcançável):
 * - Espelha os styles de `disabled:` — MENOS `pointer-events-none`. O ponto do
 *   padrão é o botão continuar hoverável e focável para que o Tooltip que
 *   explica o motivo da inatividade seja alcançado por mouse E por teclado
 *   (`<button disabled>` nativo não recebe foco nem pointer-events, o que
 *   antes obrigava a envolver o botão num `<span tabIndex={0}>`).
 * - O bloqueio de ação vira responsabilidade do JS: o guard no `onClick` cobre
 *   clique, Enter e Espaço de uma vez, porque o browser sintetiza `click` a
 *   partir das duas teclas num `<button>`. Um `onKeyDown` próprio causaria
 *   disparo duplo.
 *
 * Loading state (isLoading=true):
 * - Reusa exatamente os styles de `disabled:` da variant atual — bg-muted
 *   nas filled, transparent nas ghost/link/dashed/nav. A diferença vs
 *   disabled puro é o spinner como feedback de "processando".
 * - aria-busy="true" sinaliza state pra screen-readers (independente do
 *   `disabled` HTML, que existe pra prevenir double-click).
 * - Spinner é decorativo (aria-hidden) — texto SR-only "Loading" garante
 *   anúncio audível.
 *
 * Variants: default, destructive, success, outline, secondary, ghost, link, dashed, nav
 *
 * `success` é o par da `destructive` (2026-09-10): mesma anatomia (borda tênue,
 * fundo a 5%, texto no token), trocado o `--destructive` pelo `--success`. Não
 * é um CTA — é o botão que ABRE algo já resolvido, e a cor diz que está
 * resolvido. Para CTA principal continua sendo `default`.
 * Sizes: default (40px), sm (36px), xs (28px), lg (44px), icon (40x40), icon-xs (28x28)
 */

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-[var(--radius-button-md)] text-small leading-none font-medium transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed disabled:text-muted-foreground/50 dark:disabled:text-muted-foreground/60 disabled:opacity-100 aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground/50 dark:aria-disabled:text-muted-foreground/60 aria-disabled:opacity-100 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 gap-2",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary-hover disabled:bg-muted dark:disabled:bg-muted/40 aria-disabled:bg-muted dark:aria-disabled:bg-muted/40",
        destructive:
          "border border-destructive/20 bg-destructive/5 text-destructive dark:bg-destructive/10 dark:border-destructive/30 hover:bg-destructive/10 dark:hover:bg-destructive/20 disabled:bg-muted disabled:border-transparent dark:disabled:bg-muted/40 dark:disabled:border-transparent aria-disabled:bg-muted aria-disabled:border-transparent dark:aria-disabled:bg-muted/40 dark:aria-disabled:border-transparent",
        success:
          "border border-success/20 bg-success/5 text-success dark:bg-success/10 dark:border-success/30 hover:bg-success/10 dark:hover:bg-success/20 disabled:bg-muted disabled:border-transparent dark:disabled:bg-muted/40 dark:disabled:border-transparent aria-disabled:bg-muted aria-disabled:border-transparent dark:aria-disabled:bg-muted/40 dark:aria-disabled:border-transparent",
        outline:
          "border border-border bg-background text-secondary-foreground hover:bg-accent/10 dark:hover:bg-accent/20 hover:text-accent-foreground disabled:bg-muted disabled:border-transparent dark:disabled:bg-muted/40 aria-disabled:bg-muted aria-disabled:border-transparent dark:aria-disabled:bg-muted/40",
        secondary:
          "bg-secondary/10 text-secondary-foreground hover:bg-accent/20 dark:hover:bg-accent/30 disabled:bg-muted dark:disabled:bg-muted/40 aria-disabled:bg-muted dark:aria-disabled:bg-muted/40",
        ghost:
          "text-secondary-foreground hover:bg-accent/10 dark:hover:bg-accent/20 hover:text-accent-foreground disabled:bg-transparent disabled:hover:bg-transparent aria-disabled:bg-transparent aria-disabled:hover:bg-transparent",
        link:
          "text-primary underline-offset-4 hover:underline rounded-none disabled:bg-transparent aria-disabled:bg-transparent",
        dashed:
          "border-2 border-dashed border-primary/10 bg-transparent text-secondary-foreground dark:border-primary/20 dark:bg-primary/5 hover:bg-primary/10 hover:border-primary hover:text-primary disabled:bg-transparent disabled:border-muted disabled:hover:bg-transparent disabled:hover:border-muted dark:disabled:bg-transparent aria-disabled:bg-transparent aria-disabled:border-muted aria-disabled:hover:bg-transparent aria-disabled:hover:border-muted dark:aria-disabled:bg-transparent",
        nav:
          "text-foreground hover:bg-accent/10 dark:hover:bg-accent/20 justify-start focus-visible:ring-0 disabled:bg-transparent disabled:hover:bg-transparent aria-disabled:bg-transparent aria-disabled:hover:bg-transparent",
      },
      size: {
        /* `md` é o nome canônico (alinha com Tabs xs/sm/md). `default` fica
           como alias mantido pra back-compat — produz exatamente o mesmo
           tamanho. Em v3 podemos dropar `default`; até lá, ambos válidos. */
        md: "h-10 px-4 py-2",
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3 rounded-[var(--radius-button-sm)]",
        xs: "h-7 px-2.5 text-caption rounded-[var(--radius-button-sm)] [&_svg]:size-3",
        "2xs": "h-6 px-2 text-tiny rounded-[var(--radius-button-sm)] gap-1.5 [&_svg]:size-3",
        lg: "h-11 px-8",
        icon: "h-10 w-10",
        "icon-sm": "h-8 w-8",
        "icon-xs": "h-7 w-7 [&_svg]:size-3",
        "icon-2xs": "h-6 min-w-6 px-2 [&_svg]:size-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
  VariantProps<typeof buttonVariants> {
  asChild?: boolean
  isLoading?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      isLoading = false,
      children,
      disabled,
      onClick,
      "aria-disabled": ariaDisabled,
      ...props
    },
    ref
  ) => {
    const Comp = asChild ? Slot : "button"
    // `aria-disabled="false"` é o mesmo que ausente — só bloqueia o verdadeiro.
    const isAriaDisabled = ariaDisabled === true || ariaDisabled === "true"

    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      if (isAriaDisabled) {
        // preventDefault também impede o submit de um `type="submit"`, que o
        // `disabled` real bloquearia; stopPropagation espelha o fato de que um
        // botão desabilitado nunca entrega o clique a um container clicável.
        event.preventDefault()
        event.stopPropagation()
        return
      }
      onClick?.(event)
    }

    if (isLoading) {
      return (
        <Comp
          data-slot="button"
          className={cn(buttonVariants({ variant, size, className }), "disabled:cursor-wait")}
          ref={ref}
          disabled
          aria-busy="true"
          aria-disabled={ariaDisabled}
          onClick={onClick}
          {...props}
        >
          <Loader2 className="animate-spin" aria-hidden="true" />
          {children}
          <span className="sr-only">Loading</span>
        </Comp>
      )
    }

    return (
      <Comp
        data-slot="button"
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled}
        aria-disabled={ariaDisabled}
        onClick={handleClick}
        {...props}
      >
        {children}
      </Comp>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
