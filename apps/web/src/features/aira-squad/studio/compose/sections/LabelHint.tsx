import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";

/**
 * A dica de um rótulo: o ícone `Info` ao lado do `Label`, com a frase no
 * tooltip (usuário, 2026-09-10: "coloque em tooltip com ícone de tooltip").
 *
 * É a exceção à regra de 03/09 de que a regra de um campo fica VISÍVEL como
 * helper, e o usuário a abriu de propósito para duas frases do bloco 5 (quem
 * lê a postura; de que sessão é o roteiro): são explicações de leitura, não
 * instruções de preenchimento, e ocupavam uma linha inteira sob rótulos de
 * quem já sabe o que o campo é. Use só para isso: helper que muda o que se
 * escreve continua visível.
 *
 * O gatilho é um `<button>` com `aria-label`, e não um `<span>`: a dica tem
 * de chegar pelo teclado, e o leitor de tela precisa de um nome no ícone.
 */
export function LabelHint({ texto }: { texto: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={texto}
          className="inline-flex shrink-0 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Info className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-64">
        <p>{texto}</p>
      </TooltipContent>
    </Tooltip>
  );
}
