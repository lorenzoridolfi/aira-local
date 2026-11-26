import { useMemo } from "react";
import { Box, ClipboardPen, Shapes } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@aira/ui/components/accordion";
import { ArtifactTree } from "@aira/ui/patterns/artifact-tree";
import { buildPickerModel } from "./attachments/picker-model";

/**
 * Conteúdo do modal "Itens criados": categorias em accordions (pesquisa
 * qualitativa + entregáveis das squads), cada uma renderizada pela primitiva
 * ArtifactTree em modo seleção. Pastas têm checkbox-mãe com estado
 * indeterminate; a seleção é controlada pelo pai como conjunto de ids de folha.
 */

export type ArtifactCategory = "quali" | "deliverables" | "spaces";

interface ArtifactPickerProps {
  selectedIds: ReadonlySet<string>;
  onSelectionChange: (next: Set<string>) => void;
  /** Categorias a exibir (default: todas). */
  categories?: ArtifactCategory[];
}

export function ArtifactPicker({
  selectedIds,
  onSelectionChange,
  // No demo de totem só entregáveis das squads são anexáveis (Pesquisa Quali e
  // Espaços foram removidos). As categorias seguem suportadas via prop.
  categories = ["deliverables"],
}: ArtifactPickerProps) {
  const { qualiNodes, deliverableNodes, spaceNodes } = useMemo(buildPickerModel, []);
  const show = (c: ArtifactCategory) => categories.includes(c);

  return (
    <Accordion type="multiple" size="sm" className="w-full">
      {show("quali") && (
        <AccordionItem value="quali">
          <AccordionTrigger chevronPosition="left">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ClipboardPen className="size-3.5" />
              Pesquisa qualitativa
            </span>
          </AccordionTrigger>
          <AccordionContent className="px-2 pt-0 pb-2">
            <ArtifactTree
              nodes={qualiNodes}
              selectedIds={selectedIds}
              onSelectionChange={onSelectionChange}
              selectionPosition="trailing"
            />
          </AccordionContent>
        </AccordionItem>
      )}

      {show("deliverables") && (
        <AccordionItem value="deliverables">
          <AccordionTrigger chevronPosition="left">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Shapes className="size-3.5" />
              Entregáveis das squads
            </span>
          </AccordionTrigger>
          <AccordionContent className="px-2 pt-0 pb-2">
            <ArtifactTree
              nodes={deliverableNodes}
              selectedIds={selectedIds}
              onSelectionChange={onSelectionChange}
              selectionPosition="trailing"
            />
          </AccordionContent>
        </AccordionItem>
      )}

      {show("spaces") && (
        <AccordionItem value="spaces">
          <AccordionTrigger chevronPosition="left">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Box className="size-3.5" />
              Espaços
            </span>
          </AccordionTrigger>
          <AccordionContent className="px-2 pt-0 pb-2">
            <ArtifactTree
              nodes={spaceNodes}
              selectedIds={selectedIds}
              onSelectionChange={onSelectionChange}
              selectionPosition="trailing"
            />
          </AccordionContent>
        </AccordionItem>
      )}
    </Accordion>
  );
}
