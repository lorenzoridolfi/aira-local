import * as React from "react";

import { cn } from "../lib/utils";
import { Spinner } from "./spinner";

interface FullPageLoaderProps extends React.ComponentProps<"div"> {
  /** Texto acessível exibido sob o spinner. Default: "Carregando". */
  label?: string;
}

/**
 * Full Page Loader
 *
 * Loader centralizado em tela cheia com região acessível (role="status",
 * aria-live="polite"). Usado em gates de sessão/auth enquanto o estado inicial
 * não resolveu.
 */
function FullPageLoader({ label = "Carregando", className, ...props }: FullPageLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex min-h-screen flex-col items-center justify-center gap-3",
        className,
      )}
      {...props}
    >
      <Spinner size="lg" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

export { FullPageLoader };
export type { FullPageLoaderProps };
