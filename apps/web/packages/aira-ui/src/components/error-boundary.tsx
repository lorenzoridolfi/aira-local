import * as React from "react";

import { cn } from "../lib/utils";
import { Button } from "./button";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /**
   * Fallback custom. Quando ausente, usa o fallback padrão (role="alert" +
   * botão "Recarregar"). `null` é um fallback válido (não renderiza nada).
   */
  fallback?: React.ReactNode;
  /** Telemetria — recebe o erro e o componentStack (componentDidCatch). */
  onError?: (error: Error, info: React.ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Error Boundary
 *
 * Captura erros de render/lifecycle na subárvore e exibe um fallback em vez de
 * derrubar a aplicação inteira. Implementado como class component porque os
 * hooks de erro do React (getDerivedStateFromError/componentDidCatch) só
 * existem em classes.
 */
class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.props.onError?.(error, info);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) return this.props.fallback;
      return (
        <div
          role="alert"
          className={cn(
            "flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center",
          )}
        >
          <div className="space-y-1">
            <p className="text-base font-medium text-foreground">Algo deu errado</p>
            <p className="text-sm text-muted-foreground">
              Ocorreu um erro inesperado. Tente recarregar a página.
            </p>
          </div>
          <Button onClick={() => window.location.reload()}>Recarregar</Button>
        </div>
      );
    }
    return this.props.children;
  }
}

export { ErrorBoundary };
export type { ErrorBoundaryProps };
