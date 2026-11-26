import * as React from "react";

import { cn } from "../lib/utils";
import { Button } from "./button";

interface ErrorStateAction {
  label: string;
  onClick: () => void;
}

interface ErrorStateProps extends React.ComponentProps<"div"> {
  /** Título do estado de erro. Default: "Algo deu errado". */
  title?: string;
  /** Texto explicativo opcional abaixo do título. */
  description?: string;
  /** Ícone opcional acima do título. */
  icon?: React.ReactNode;
  /** Ação primária (botão filled). */
  action?: ErrorStateAction;
  /** Ação secundária (botão outline). */
  secondaryAction?: ErrorStateAction;
}

/**
 * Error State
 *
 * Bloco de erro centralizado e acessível (role="alert") com título, descrição e
 * até duas ações. Usado para falhas de carregamento e telas de bloqueio (ex.:
 * conta sem acesso). Para capturar exceções de render, ver `ErrorBoundary`.
 */
function ErrorState({
  title = "Algo deu errado",
  description,
  icon,
  action,
  secondaryAction,
  className,
  ...props
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 p-6 text-center",
        className,
      )}
      {...props}
    >
      {icon ? (
        <div className="text-muted-foreground [&_svg]:size-8">{icon}</div>
      ) : null}
      <div className="space-y-1">
        <p className="text-base font-medium text-foreground">{title}</p>
        {description ? (
          <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action || secondaryAction ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {action ? <Button onClick={action.onClick}>{action.label}</Button> : null}
          {secondaryAction ? (
            <Button variant="outline" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export { ErrorState };
export type { ErrorStateProps };
