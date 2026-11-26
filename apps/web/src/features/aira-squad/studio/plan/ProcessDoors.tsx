import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { SwitchRecipeDialog, type RecipeOption } from "../compose/page/SwitchRecipeDialog";

/**
 * O processo vazio, no bloco 3 do plano: as duas portas que a `WorkflowBand`
 * abria até 2026-09-08 (usar um processo que já existe, começar pela primeira
 * fase). Vieram para cá porque esta é a terceira pergunta da §6.5, e ela se
 * responde depois da decisão, não em cima dela. A lista já chega ordenada
 * pela decisão (`rankRecipes`) e sem o processo próprio; aqui só se mostra.
 *
 * Sem texto de erro: "0 fases" já é a pendência laranja do bloco, e "não roda
 * sem processo" é achado da revisão, onde publicar consulta.
 */
export function ProcessDoors({
  opcoes,
  onSwitchRecipe,
  onAddPhase,
}: {
  /** Já sem o processo próprio e já ordenadas. */
  opcoes: RecipeOption[];
  onSwitchRecipe: (slug: string) => void;
  onAddPhase: () => void;
}) {
  const [maisAberto, setMaisAberto] = useState(false);
  const visiveis = opcoes.slice(0, 5);

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Sem fases ainda</p>
      {visiveis.length > 0 && (
        <div className="rounded-md border border-border p-3">
          <p className="mb-2 text-xs font-medium">Usar um processo que já existe</p>
          <ul className="grid gap-1" aria-label="Processos existentes">
            {visiveis.map((opcao) => (
              <li key={opcao.slug}>
                <button
                  type="button"
                  onClick={() => onSwitchRecipe(opcao.slug)}
                  className="flex w-full items-center gap-2 rounded-sm px-1.5 py-1 text-left text-xs transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {/* Sem o "usado por N squads" (Daily de 22/10): o squad leva uma
                      cópia, e a contagem fazia crer que editar mexia nos outros. */}
                  <span className="min-w-0 flex-1 truncate">
                    {opcao.name || opcao.slug}
                    <span className="text-muted-foreground"> · {opcao.phases} fases</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {opcoes.length > 5 && (
            <button
              type="button"
              onClick={() => setMaisAberto(true)}
              className="mt-1.5 px-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
            >
              …mais {opcoes.length - 5}
            </button>
          )}
        </div>
      )}
      <div>
        <Button variant="outline" size="sm" onClick={onAddPhase}>
          <Plus className="size-3.5" />
          Começar pela primeira fase
        </Button>
      </div>
      {/* Só o "…mais N" abre o diálogo: lá a lista é longa e o custo de cada
          opção (quantos squads a usam) é o que decide. */}
      <SwitchRecipeDialog
        open={maisAberto}
        onOpenChange={setMaisAberto}
        options={opcoes}
        currentSlug=""
        onSwitch={onSwitchRecipe}
      />
    </div>
  );
}
