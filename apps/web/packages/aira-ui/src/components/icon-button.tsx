import * as React from "react";

import { cn } from "../lib/utils";
import { Button } from "./button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

type IconButtonSize = "xs" | "sm" | "md";
type IconButtonVariant = "ghost" | "secondary" | "outline";

const SIZE_TO_BUTTON_SIZE: Record<IconButtonSize, "icon-xs" | "icon-sm" | "icon"> = {
  xs: "icon-xs",
  sm: "icon-sm",
  md: "icon",
};

export interface IconButtonProps
  extends Omit<React.ComponentProps<"button">, "aria-label"> {
  /** Texto acessível — vira `aria-label` e (se `tooltip!==false`) o conteúdo do Tooltip. */
  label: string;
  /** xs=28, sm=32 (default, igual SidebarMenuButton colapsado), md=40. */
  size?: IconButtonSize;
  /** Subset do Button. `ghost` é o default — ação inline em topbars/sidebars. */
  variant?: IconButtonVariant;
  /** Shortcut pra estado ativo (renderiza como `variant="secondary"`). */
  isActive?: boolean;
  /** Envolve em Tooltip. Default true. */
  tooltip?: boolean;
  /** Lado do tooltip. */
  tooltipSide?: "top" | "right" | "bottom" | "left";
  /** Aplica scale-110 no ícone ao hover (assinatura do sidebar). Default true. */
  animate?: boolean;
  asChild?: boolean;
}

/**
 * IconButton — primitivo de botão só com ícone, com tooltip e aria-label
 * baked-in. Wrapper sobre `Button` (size icon-*) que padroniza:
 *   - aria-label obrigatório via `label` (acessibilidade não-opcional)
 *   - Tooltip com mesmo texto do label (uma fonte da verdade)
 *   - Animação scale-110 no hover do ícone (mesma assinatura visual do sidebar)
 *
 * Use em topbars, headers, toolbars, ou em qualquer lugar que precise de uma
 * ação compacta sem texto visível. Para sidebar, continue usando o composto
 * `SidebarMenuButton` (suporta label + colapsamento).
 */
function IconButton({
  label,
  size = "sm",
  variant = "ghost",
  isActive = false,
  tooltip = true,
  tooltipSide = "top",
  animate = true,
  asChild = false,
  className,
  children,
  ...props
}: IconButtonProps) {
  const buttonSize = SIZE_TO_BUTTON_SIZE[size];
  const effectiveVariant: IconButtonVariant = isActive ? "secondary" : variant;

  const button = (
    <Button
      asChild={asChild}
      variant={effectiveVariant}
      size={buttonSize}
      aria-label={label}
      aria-pressed={isActive || undefined}
      data-slot="icon-button"
      className={cn(animate && "group", className)}
      {...props}
    >
      {animate ? (
        <span className="contents [&>svg]:transition-transform [&>svg]:duration-200 [&>svg]:ease-out group-hover:[&>svg]:scale-110">
          {children}
        </span>
      ) : (
        children
      )}
    </Button>
  );

  if (!tooltip) return button;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side={tooltipSide}>{label}</TooltipContent>
    </Tooltip>
  );
}

export { IconButton };
