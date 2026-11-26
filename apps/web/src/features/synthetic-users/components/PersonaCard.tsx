/**
 * PersonaCard.tsx — Card de persona (grupo) no modo grid.
 * Campos: avatar group · label · tag · público e contagem · dropdown menu · checkbox.
 * A casca (canto, cabeçalho, rodapé) é a do `CollectionCard`.
 */

import { useState } from "react";
import { Download, FileDown, Trash2 } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import {
  CollectionCard,
  CollectionCardMenuButton,
  CollectionCardMeta,
  CollectionCardTag,
} from "@/components/shared/CollectionCard";
import { TagSubmenu } from "@/features/review/components/TagPicker";

import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";
import { AvatarGroup, getGroupAudience, getGroupCount } from "./persona-card-helpers";

interface PersonaCardProps {
  cluster: PersonaGroup;
  personas?: PersonaProfile[];
  isSelected: boolean;
  onClick: (cluster: PersonaGroup) => void;
  onToggleSelection: (id: string) => void;
  onDelete?: (cluster: PersonaGroup) => void;
  onDownload?: (cluster: PersonaGroup) => void;
  /** Troca a tag do grupo já criado (single-select; `[]` tira a tag). */
  onChangeTags?: (cluster: PersonaGroup, tags: string[]) => void;
  /** Tags dos outros grupos, sugeridas junto com o catálogo local. */
  knownTags?: string[];
  /** Baixa o relatório de uso da LLM da geração do grupo. Só `mjv-admin`: quem chama passa
      o handler apenas para esse papel, e sem ele o item some (não fica desabilitado). */
  onExportLlmReport?: (cluster: PersonaGroup) => void;
  /** Exibe o checkbox de seleção. Default true; false oculta a seleção. */
  selectable?: boolean;
}

export function PersonaCard({
  cluster,
  personas,
  isSelected,
  onClick,
  onToggleSelection,
  onDelete,
  onDownload,
  onChangeTags,
  knownTags,
  onExportLlmReport,
  selectable = true,
}: PersonaCardProps) {
  const showDropdown = Boolean(onDelete || onDownload || onChangeTags || onExportLlmReport);
  const tags = cluster.tags ?? [];
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <CollectionCard
      onClick={() => { if (!menuOpen) onClick(cluster); }}
      selection={selectable ? { checked: isSelected, onToggle: () => onToggleSelection(cluster.id) } : undefined}
      media={<AvatarGroup id={cluster.id} cluster={cluster} personas={personas} />}
      title={cluster.label}
      footerStart={<CollectionCardTag tag={tags[0]} />}
      footerEnd={
        <CollectionCardMeta prefix={getGroupAudience(cluster)}>{getGroupCount(cluster)}</CollectionCardMeta>
      }
      actions={
        showDropdown && (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <CollectionCardMenuButton />
            </DropdownMenuTrigger>
            <DropdownMenuContent size="xs" align="end" className="w-48">
              {onDownload && (
                <DropdownMenuItem onSelect={() => onDownload(cluster)}>
                  <Download className="h-4 w-4 mr-2 text-muted-foreground" />
                  Baixar
                </DropdownMenuItem>
              )}
              {onChangeTags && (
                <TagSubmenu
                  value={tags}
                  onChange={(next) => onChangeTags(cluster, next)}
                  onDone={() => setMenuOpen(false)}
                  extraTags={knownTags}
                />
              )}
              {onExportLlmReport && (
                <DropdownMenuItem onSelect={() => onExportLlmReport(cluster)}>
                  <FileDown className="h-4 w-4 mr-2 text-muted-foreground" />
                  Exportar relatório de LLM
                </DropdownMenuItem>
              )}
              {(onDownload || onChangeTags || onExportLlmReport) && onDelete && <DropdownMenuSeparator />}
              {onDelete && (
                <DropdownMenuItem
                  onSelect={() => onDelete(cluster)}
                  className="text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Apagar
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
    />
  );
}
