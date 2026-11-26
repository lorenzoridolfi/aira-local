import { Chip } from "@aira/ui/components/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { cn } from "@/lib/utils";

export interface RecipeOption {
  slug: string;
  name: string;
  phases: number;
}

/**
 * Trocar de processo: o squad passa a rodar uma CÓPIA de outro processo do
 * acervo. A lista dizia quantos squads usavam cada um, o custo de mexer nele
 * depois; desde a Daily de 22/10 o squad leva uma cópia (`copiarProcesso`) e esse
 * custo não existe mais. A mesa herda os assentos do escolhido; quem não tiver
 * assento fica apontado na revisão, não some.
 */
export function SwitchRecipeDialog({
  open,
  onOpenChange,
  options,
  currentSlug,
  onSwitch,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: RecipeOption[];
  currentSlug: string;
  onSwitch: (slug: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Trocar de processo</DialogTitle>
          <DialogDescription>
            O squad leva uma cópia do processo escolhido, com os assentos dele.
            Quem ficar sem assento aparece na revisão.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid max-h-80 gap-1.5 overflow-y-auto" aria-label="Processos">
          {options.map((opcao) => {
            const atual = opcao.slug === currentSlug;
            return (
              <li key={opcao.slug}>
                <button
                  type="button"
                  disabled={atual}
                  onClick={() => {
                    onSwitch(opcao.slug);
                    onOpenChange(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md border border-border px-3 py-2 text-left text-sm transition-colors outline-none",
                    "focus-visible:ring-2 focus-visible:ring-ring/50",
                    atual ? "bg-muted/60 text-muted-foreground" : "hover:bg-muted/40",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {opcao.name || opcao.slug}
                    <span className="text-muted-foreground"> · {opcao.phases} fases</span>
                  </span>
                  {atual && (
                    <Chip variant="outline" size="xs">
                      atual
                    </Chip>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
