/**
 * PersonaListItem.tsx — Linha de persona (grupo) no modo lista.
 * Campos: checkbox · avatar group · label · badge cliente · ações (hover) · sample count.
 */

import { useState } from "react";
import { Download, Eye, Trash2 } from "lucide-react";

import { Badge } from "@aira/ui/components/badge";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Heading } from "@aira/ui/components/heading";
import { IconButton } from "@aira/ui/components/icon-button";
import { cn } from "@/lib/utils";
import { TagIconButton } from "@/features/review/components/TagPicker";

import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";
import {
  AvatarGroup,
  formatShortDate,
  getGroupCount,
} from "./persona-card-helpers";

interface PersonaListItemProps {
  cluster: PersonaGroup;
  personas?: PersonaProfile[];
  isSelected: boolean;
  isFirst?: boolean;
  onToggleSelection: (id: string) => void;
  onView: (cluster: PersonaGroup) => void;
  onDelete?: (cluster: PersonaGroup) => void;
  onDownload?: (cluster: PersonaGroup) => void;
  /** Troca a tag do grupo (single-select; `[]` tira a tag). */
  onChangeTags?: (cluster: PersonaGroup, tags: string[]) => void;
  /** Tags dos outros grupos, sugeridas junto com o catálogo local. */
  knownTags?: string[];
  /** Exibe o checkbox de seleção. Default true; false oculta a seleção e o
   *  clique na linha passa a abrir o grupo (onView). */
  selectable?: boolean;
}

export function PersonaListItem({
  cluster,
  personas,
  isSelected,
  isFirst = false,
  onToggleSelection,
  onView,
  onDelete,
  onDownload,
  onChangeTags,
  knownTags,
  selectable = true,
}: PersonaListItemProps) {
  const [tagAberta, setTagAberta] = useState(false);
  const sampleCount = getGroupCount(cluster);
  const dateLabel = formatShortDate(cluster.generated_at ?? cluster.created_at);
  const tag = cluster.tags?.[0];

  return (
    <div // NOSONAR
      // A linha aninha Checkbox e botões de ação com `e.stopPropagation()`
      // próprios; virar <button> nativo geraria botão-dentro-de-botão (HTML
      // inválido) e quebraria esse isolamento de clique. `role="button"` +
      // `tabIndex`/`onKeyDown` abaixo já cobrem a semântica e o teclado.
      role="button"
      tabIndex={0}
      aria-pressed={selectable ? isSelected : undefined}
      onClick={() => (selectable ? onToggleSelection(cluster.id) : onView(cluster))}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (selectable) onToggleSelection(cluster.id);
          else onView(cluster);
        }
      }}
      className={cn(
        "group flex flex-col md:flex-row md:items-center gap-1.5 md:gap-3 px-4 py-3 bg-card hover:bg-accent/10 cursor-pointer transition-colors duration-200",
        !isFirst && "border-t border-border",
        isSelected && "bg-primary/5"
      )}
    >
      {/* Row 1 (mobile) / Left+name (desktop): Checkbox + Avatares + Nome + Count em mobile */}
      <div className="flex items-center gap-3 min-w-0 md:contents">
        {selectable && (
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelection(cluster.id)}
            onClick={(e) => e.stopPropagation()}
            className="size-4 shrink-0 bg-background dark:bg-foreground/10 shadow-sm"
          />
        )}
        <div className="w-[60px] shrink-0">
          <AvatarGroup id={cluster.id} cluster={cluster} personas={personas} />
        </div>
        <div className="min-w-0 flex-1 md:w-[400px] md:flex-initial flex flex-col justify-center">
          <Heading variant="h6" as="h4" weight="medium" className="truncate">{cluster.label}</Heading>
        </div>
        {/* Count em mobile fica no fim da row 1 */}
        <span className="md:hidden text-xs text-muted-foreground tabular-nums font-semibold shrink-0">
          {sampleCount}
        </span>
      </div>

      {/* Row 2 (mobile) / inline (desktop): Date + Tag + Actions + Count desktop */}
      <div className="flex items-center gap-2 md:gap-3 pl-[80px] md:pl-0 md:contents">
        <span className="text-[10px] text-muted-foreground shrink-0 tabular-nums">
          {dateLabel}
        </span>
        {tag && (
          <Badge variant="default" className="text-[10px] font-medium px-1.5 py-0 h-4 shrink-0">
            {tag}
          </Badge>
        )}
        <div
          className={cn(
            "hidden md:flex items-center gap-0.5 shrink-0 ml-auto transition-opacity",
            tagAberta ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          )}
        >
          {/* animate={false}: a linha é `group`, e o group-hover do IconButton aumentaria os ícones todos ao passar na linha. */}
          <IconButton
            size="xs"
            label="Ver personas"
            animate={false}
            className="text-muted-foreground"
            onClick={(e) => {
              e.stopPropagation();
              onView(cluster);
            }}
          >
            <Eye />
          </IconButton>
          {onChangeTags && (
            <TagIconButton
              value={cluster.tags ?? []}
              onChange={(next) => onChangeTags(cluster, next)}
              extraTags={knownTags}
              onOpenChange={setTagAberta}
            />
          )}

          {onDownload && (
            <IconButton
              size="xs"
              label="Baixar"
              animate={false}
              className="text-muted-foreground"
              onClick={(e) => {
                e.stopPropagation();
                onDownload(cluster);
              }}
            >
              <Download />
            </IconButton>
          )}
          {onDelete && (
            <IconButton
              size="xs"
              label="Apagar"
              animate={false}
              className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(cluster);
              }}
            >
              <Trash2 />
            </IconButton>
          )}
        </div>
        <span className="hidden md:inline text-xs text-muted-foreground tabular-nums font-semibold shrink-0">
          {sampleCount}
        </span>
      </div>

    </div>
  );
}
