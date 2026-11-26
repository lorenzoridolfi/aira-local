import { Lock } from "lucide-react";
import { Button } from "@aira/ui/components/button";

/**
 * O que a sala mostra no lugar da sessão quando outra pessoa está com ela aberta
 * (29/10, um usuário por vez): quem é, por que não abre e a volta para Sessões. Sem
 * "tentar de novo": a trava vence sozinha quando a pessoa sai, e o card em Sessões
 * reabre no mesmo momento.
 */
export function SessaoEmEdicao({ porNome, onVoltar }: { porNome: string; onVoltar: () => void }) {
  return (
    <div role="status" className="flex h-full w-full items-center justify-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <Lock className="size-5 text-muted-foreground" aria-hidden />
        <p className="text-small font-medium text-foreground">Em edição por {porNome}</p>
        <p className="text-caption text-muted-foreground">
          Só uma pessoa abre a sessão por vez. Ela volta a ficar disponível quando {porNome} sair.
        </p>
        <Button variant="outline" size="sm" onClick={onVoltar}>
          Voltar às sessões
        </Button>
      </div>
    </div>
  );
}
