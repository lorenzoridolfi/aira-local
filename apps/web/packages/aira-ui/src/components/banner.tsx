import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";
import { Button } from "./button";

const bannerVariants = cva(
  "flex items-center gap-3 border px-4 py-2.5 text-sm [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      tone: {
        info: "border-info/30 bg-info/10 text-foreground",
        warning: "border-warning/30 bg-warning/10 text-foreground",
        danger: "border-destructive/30 bg-destructive/10 text-foreground",
        success: "border-success/30 bg-success/10 text-foreground",
      },
    },
    defaultVariants: {
      tone: "info",
    },
  },
);

interface BannerAction {
  label: string;
  onClick: () => void;
}

interface BannerProps
  extends React.ComponentProps<"div">,
    VariantProps<typeof bannerVariants> {
  /** Ícone à esquerda do conteúdo. */
  icon?: React.ReactNode;
  /** Ação opcional à direita (botão outline). */
  action?: BannerAction;
}

/**
 * Banner
 *
 * Faixa persistente de contexto/aviso (não-dismissible) com tom semântico,
 * ícone opcional e ação à direita. Para erros bloqueantes use `ErrorState`.
 */
function Banner({ tone, icon, action, className, children, ...props }: BannerProps) {
  return (
    <div className={cn(bannerVariants({ tone }), className)} {...props}>
      {icon ? <span className="text-muted-foreground">{icon}</span> : null}
      <div className="min-w-0 flex-1">{children}</div>
      {action ? (
        <Button variant="outline" size="sm" onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

export { Banner, bannerVariants };
export type { BannerProps };
