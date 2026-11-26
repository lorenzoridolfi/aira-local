import type { ComponentProps, ReactNode } from "react";
import { MoreVertical } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Skeleton } from "@aira/ui/components/skeleton";
import { cn } from "@/lib/utils";

/**
 * O card das grades de coleção: grupos de personas, pesquisas quali e espaços.
 *
 * Eram três cópias (`PersonaCard`, `QualiCard`, `WorkspaceCard`) com o mesmo
 * hover e a mesma anatomia, que divergiram no que ninguém decidiu: raio, `pt-6`
 * só em Espaços, o ⋮ em `right-2` num e `right-3` no outro, e o badge trocando
 * de lado no rodapé. A casca agora decide isso uma vez; cada card só diz o que
 * vai em cada slot e guarda o próprio menu e os próprios diálogos.
 *
 * Anatomia: cabeçalho de 24px (avatares, ícone com rótulo, ícone do espaço),
 * título em até duas linhas e rodapé com o TEXTO à esquerda (a tag) e o NÚMERO
 * à direita (contagem, data). O canto leva o ⋮ e o checkbox, que só aparecem
 * no hover ou com o card marcado.
 */

const GRADE = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 auto-rows-fr";

export function CollectionGrid({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn(GRADE, className)}>{children}</div>;
}

const SKELETON_KEYS = Array.from({ length: 10 }, (_, i) => `collection-skeleton-${i}`);

export function CollectionGridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <CollectionGrid>
      {SKELETON_KEYS.slice(0, count).map((key) => (
        <div key={key} className="rounded-lg border border-border p-4 flex flex-col items-start h-full">
          <Skeleton className="size-6 rounded-md mb-3" />
          <Skeleton className="h-4 w-3/4 rounded" />
          <Skeleton className="h-3 w-1/2 rounded mt-auto pt-2" />
        </div>
      ))}
    </CollectionGrid>
  );
}

interface CollectionCardProps {
  /** Cabeçalho do card, na linha de 24px. */
  media: ReactNode;
  title: ReactNode;
  /** Rodapé à esquerda: texto, como a tag (`CollectionCardTag`). */
  footerStart?: ReactNode;
  /** Rodapé à direita: o número (`CollectionCardMeta`). */
  footerEnd?: ReactNode;
  /** O ⋮ já montado, com o `CollectionCardMenuButton` como gatilho. */
  actions?: ReactNode;
  /** Sem ele o checkbox não aparece. */
  selection?: { checked: boolean; onToggle: () => void };
  /** Abrindo o resultado: o card espera em vez de aceitar outro clique. */
  busy?: boolean;
  onClick?: () => void;
  className?: string;
  /** Diálogos do card (confirmação de apagar), fora do fluxo visual. */
  children?: ReactNode;
}

export function CollectionCard({
  media,
  title,
  footerStart,
  footerEnd,
  actions,
  selection,
  busy = false,
  onClick,
  className,
  children,
}: CollectionCardProps) {
  const selected = selection?.checked ?? false;
  return (
    <Card
      className={cn(
        "relative flex flex-col items-start h-full overflow-hidden group cursor-pointer border-border bg-card transition-all duration-300 hover:bg-accent/10 hover:border-primary/50 gap-0 p-4 rounded-lg",
        selected && "border-primary bg-primary/5",
        busy && "cursor-wait opacity-70",
        className,
      )}
      onClick={onClick}
    >
      {(actions || selection) && (
        <div
          className={cn(
            // top/right 3.5 centram o botão de 28px na linha de 24px do cabeçalho
            // (o mesmo eixo do ícone) e espelham o respiro do ícone à esquerda.
            "absolute top-3.5 right-3.5 z-10 flex items-center gap-0.5 transition-opacity duration-200",
            // Com o menu aberto o canto fica, mesmo com o ponteiro já no menu.
            selected ? "opacity-100" : "opacity-0 group-hover:opacity-100 has-[[data-state=open]]:opacity-100",
          )}
        >
          {actions}
          {selection && (
            <Checkbox
              checked={selection.checked}
              onCheckedChange={selection.onToggle}
              onClick={(e) => e.stopPropagation()}
              className="size-4 bg-background dark:bg-foreground/10 shadow-sm"
            />
          )}
        </div>
      )}

      {/* pr-14 deixa o cabeçalho livre do ⋮/checkbox do canto. */}
      <div className="mb-3 flex h-6 w-full min-w-0 items-center pr-14">{media}</div>

      <CardTitle size="sm" lines={2}>{title}</CardTitle>

      {(footerStart || footerEnd) && (
        <div className="flex items-center justify-between w-full mt-auto pt-2 gap-2">
          {footerStart}
          {footerEnd}
        </div>
      )}

      {children}
    </Card>
  );
}

/** O gatilho ⋮ do canto: o ghost do DS, com o hover dele (`accent/10`). O clique
 *  não sobe até o card, que abriria o item. */
export function CollectionCardMenuButton({ className, onClick, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label="Mais opções"
      {...props}
      // Aberto, o ⋮ fica no estado de hover enquanto o ponteiro está no menu.
      className={cn("text-muted-foreground data-[state=open]:bg-accent/10 dark:data-[state=open]:bg-accent/20", className)}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(e);
      }}
    >
      <MoreVertical />
    </Button>
  );
}

/** A tag do rodapé, à esquerda. Sem tag não ocupa lugar. `shrink` deixa a tag
 *  longa cortar com reticências antes de empurrar o número da direita. */
export function CollectionCardTag({ tag, shrink = false }: { tag?: string; shrink?: boolean }) {
  if (!tag) return null;
  return (
    <Badge
      variant="default"
      title={shrink ? tag : undefined}
      className={cn(
        "text-[10px] font-medium px-1.5 py-0 h-4",
        shrink ? "min-w-0 shrink justify-start" : "shrink-0",
      )}
    >
      {shrink ? <span className="truncate">{tag}</span> : tag}
    </Badge>
  );
}

/** O número do rodapé, à direita, com o prefixo opcional: "B2B · 12", "Interno · 08/04/2026". */
export function CollectionCardMeta({ prefix, children }: { prefix?: ReactNode; children: ReactNode }) {
  return (
    <span className="text-[10px] text-muted-foreground tabular-nums font-semibold ml-auto shrink-0">
      {prefix && (
        <>
          {prefix}
          <span aria-hidden="true" className="mx-1">·</span>
        </>
      )}
      {children}
    </span>
  );
}
