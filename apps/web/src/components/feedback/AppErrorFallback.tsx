import { Button } from "@aira/ui/components/button";
import { chunkFalhou } from "@/lib/chunk-reload";

/**
 * Fallback da `ErrorBoundary` do app. O `fallback` do design system é fixo e não
 * recebe o erro, então a causa vem do `chunkFalhou()`: quando um chunk de build
 * antigo falhou e a recarga automática já foi gasta, a tela diz que saiu versão
 * nova em vez de "Algo deu errado". O resto repete o fallback padrão do DS.
 */
export function AppErrorFallback() {
  const versaoNova = chunkFalhou();
  return (
    <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="space-y-1">
        <p className="text-base font-medium text-foreground">
          {versaoNova ? "Saiu uma versão nova da plataforma" : "Algo deu errado"}
        </p>
        <p className="text-sm text-muted-foreground">
          {versaoNova
            ? "Recarregue a página para continuar."
            : "Ocorreu um erro inesperado. Tente recarregar a página."}
        </p>
      </div>
      <Button onClick={() => window.location.reload()}>Recarregar</Button>
    </div>
  );
}
