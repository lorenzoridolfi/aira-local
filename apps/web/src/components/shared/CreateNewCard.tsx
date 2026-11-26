import { Plus } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";

/**
 * O cartão fantasma "Criar novo" das grades de card — personas e espaços.
 *
 * Era duas cópias (`features/synthetic-users` e `features/workspaces`) que
 * divergiram: uma era `<button>` com hover de acento, a outra era `Card` com
 * `role="button"`, `useState` de hover e o hover em `primary`. A segunda estava
 * certa, e foi de lá que a variant `dashed` do DS saiu — então o card volta
 * para a variant em vez de reescrevê-la.
 *
 * O que a variant NÃO dá é a medida: a altura vem da grade (`h-full` sobre
 * `auto-rows-fr`) e o ícone é de 32px, para o fantasma pesar o mesmo que os
 * cards vizinhos.
 *
 * Desabilitado é `aria-disabled`, e não o `disabled` nativo: o card existe para
 * explicar POR QUE a ferramenta está fora do ar, a explicação mora num tooltip,
 * e tooltip só aparece no hover ou no foco. O `Button` do DS já bloqueia o
 * clique nesse estado sem tirar o foco.
 */
export function CreateNewCard({
  onOpen,
  label = "Criar novo",
  className,
  disabled = false,
  disabledReason,
}: {
  onOpen: () => void;
  /** Rótulo do card. Default "Criar novo". */
  label?: string;
  className?: string;
  /** Inativo, mas alcançável. Reflete featureFlag do tenant. */
  disabled?: boolean;
  /** Motivo mostrado no tooltip enquanto inativo. Sem ele, não há tooltip. */
  disabledReason?: string;
}) {
  const card = (
    <Button
      variant="dashed"
      aria-disabled={disabled || undefined}
      onClick={onOpen}
      className={cn(
        "h-full flex-col gap-0.5 rounded-lg p-4",
        "[&_svg]:mb-1 [&_svg]:size-8",
        className,
      )}
    >
      <Plus />
      {label}
    </Button>
  );

  if (!disabled || !disabledReason) return card;

  return (
    <Tooltip>
      {/* O próprio card é o gatilho — o wrapper `display: contents` só existia
          para carregar o `tabIndex`, que agora vive no card. */}
      <TooltipTrigger asChild>{card}</TooltipTrigger>
      <TooltipContent side="top">{disabledReason}</TooltipContent>
    </Tooltip>
  );
}
