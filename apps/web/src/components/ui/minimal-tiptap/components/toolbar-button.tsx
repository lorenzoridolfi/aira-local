import * as React from "react"
import type { TooltipContentProps } from "@aira/ui/components/tooltip"
import { Button } from "@aira/ui/components/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

interface ToolbarButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "size"> {
  isActive?: boolean
  tooltip?: string
  tooltipOptions?: TooltipContentProps
  /** Props legadas vindas das sections (Toggle API) — ignoradas no Button. */
  size?: unknown
  variant?: unknown
  pressed?: unknown
}

/**
 * Botão da toolbar do editor minimal-tiptap.
 *
 * Usa o DS Button (variant="ghost", size="icon-2xs"):
 * - Hover: bg-accent/10 (vem do ghost variant — padrão de nav do produto)
 * - Active (isActive=true): bg-accent/10 + text-accent-foreground via data-active
 * - Disabled: transparente (após fix do DS — ghost disabled não tem bg-muted)
 *
 * O `[&_svg]:!size-3.5` força ícones a 14px porque várias seções do
 * minimal-tiptap passam `<Icon className="size-5" />` hardcoded; sem o `!`
 * o tamanho do button é sobrescrito pelo className do ícone.
 */
export const ToolbarButton = ({
  isActive,
  children,
  tooltip,
  className,
  tooltipOptions,
  // Descartar props da Toggle API que vêm das sections — se spread no Button,
  // sobrescrevem variant/size hardcoded com undefined e o componente cai pro
  // defaultVariants (variant=default → bg-primary; size=default → h-10).
  size: _size,
  variant: _variant,
  pressed: _pressed,
  ...props
}: ToolbarButtonProps) => {
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon-2xs"
      data-active={isActive ? "true" : undefined}
      className={cn(
        "[&_svg]:!size-3.5",
        "data-[active=true]:bg-accent/10 data-[active=true]:text-accent-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </Button>
  )

  if (!tooltip) {
    return button
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent {...tooltipOptions}>
        <div className="flex flex-col items-center text-center">{tooltip}</div>
      </TooltipContent>
    </Tooltip>
  )
}

ToolbarButton.displayName = "ToolbarButton"

export default ToolbarButton
