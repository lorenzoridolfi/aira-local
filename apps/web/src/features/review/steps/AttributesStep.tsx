import { Sparkles } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { MOBILE_CTA_CLEARANCE } from "@/lib/ui/spacing";
import { COPY } from "@/lib/ui/copy";
import { AttributeTable } from "../components/AttributeTable";
import type { AttributeChip } from "../types";
import { lerValores } from "../lib/chip-values";
import type { Audience } from "@/providers/ReviewContext";

interface AttributeGroup {
  id: string;
  label: string;
  description?: string;
}

interface AttributesStepProps {
  audience: Audience;
  groups: AttributeGroup[];
  attributes: AttributeChip[];
  getGroupAttrs: (groupId: string) => AttributeChip[];
  onUpdateChip: (id: string, value: string) => void;
  onUpdateChipLabel: (id: string, label: string) => void;
  onRemoveChip: (id: string) => void;
  onRestoreChip: (chip: AttributeChip) => void;
  onAddChip: (chip: AttributeChip) => void;
  onUpdateGroupChip: (groupId: string, id: string, value: string) => void;
  onUpdateGroupChipLabel: (groupId: string, id: string, label: string) => void;
  onRemoveGroupChip: (groupId: string, id: string) => void;
  onRestoreGroupChip: (groupId: string, chip: AttributeChip) => void;
  onAddGroupChip: (groupId: string, chip: AttributeChip) => void;
  onGenerate: () => void;
  isProcessing: boolean;
  disabled?: boolean;
}

/** Mensagem do tooltip explicando por que o botão de gerar está desativado.
    Processando não é motivo de bloqueio (o botão já comunica o progresso). */
function resolveDisabledReason(
  isProcessing: boolean,
  activeAttributeCount: number,
  allAttributesFilled: boolean,
): string | null {
  if (isProcessing) return null;
  if (activeAttributeCount === 0) return "Adicione ao menos um atributo para gerar personas.";
  if (!allAttributesFilled) return "Adicione ao menos uma tag em cada atributo.";
  return null;
}

export function AttributesStep({
  audience,
  groups,
  attributes,
  getGroupAttrs,
  onUpdateChip,
  onUpdateChipLabel,
  onRemoveChip,
  onRestoreChip,
  onAddChip,
  onUpdateGroupChip,
  onUpdateGroupChipLabel,
  onRemoveGroupChip,
  onRestoreGroupChip,
  onAddGroupChip,
  onGenerate,
  isProcessing,
  disabled,
}: AttributesStepProps) {
  // Atributos ativos: quando há grupos, são os atributos de cada grupo;
  // senão, a lista plana. Um atributo é "vazio" quando não tem nenhuma tag.
  const activeAttributes =
    groups.length > 0 ? groups.flatMap((g) => getGroupAttrs(g.id)) : attributes;
  const hasTags = (chip: AttributeChip) => lerValores(chip.value).length > 0;
  const allAttributesFilled =
    activeAttributes.length > 0 && activeAttributes.every(hasTags);
  const canGenerate = !disabled && !isProcessing && allAttributesFilled;

  // Mensagem do tooltip explicando por que o botão está desativado.
  const disabledReason = resolveDisabledReason(
    isProcessing,
    activeAttributes.length,
    allAttributesFilled,
  );

  return (
    <>
      <ScrollArea className="flex-1 h-0 min-h-0">
        <div className={`px-4 sm:px-8 pt-8 ${MOBILE_CTA_CLEARANCE}`}>
          <PageHeader
            title={audience === "b2b" ? "Atributos B2B" : "Atributos B2C"}
            subtitle="Edite ou adicione novos antes de gerar as personas."
            actions={
              // Em md+ no header; em <md vai pro bottom bar flutuante.
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="hidden md:inline-flex">
                    <Button
                      size="sm"
                      onClick={onGenerate}
                      disabled={!canGenerate}
                      isLoading={isProcessing}
                    >
                      {!isProcessing && <Sparkles className="h-4 w-4" />}
                      {isProcessing ? COPY.loading.generating : "Gerar personas"}
                    </Button>
                  </span>
                </TooltipTrigger>
                {disabledReason && (
                  <TooltipContent side="bottom">{disabledReason}</TooltipContent>
                )}
              </Tooltip>
            }
          />

          {groups.length > 0 ? (
            <div className="flex flex-col gap-8">
              {groups.map((g) => {
                const gAttrs = getGroupAttrs(g.id);
                return (
                  <div key={g.id} id={`group-section-${g.id}`}>
                    <AttributeTable
                      attributes={gAttrs}
                      onUpdate={(id, value) => onUpdateGroupChip(g.id, id, value)}
                      onUpdateLabel={(id, label) => onUpdateGroupChipLabel(g.id, id, label)}
                      onRemove={(id) => onRemoveGroupChip(g.id, id)}
                      onRestore={(chip) => onRestoreGroupChip(g.id, chip)}
                      onAdd={(chip) => onAddGroupChip(g.id, chip)}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <AttributeTable
              attributes={attributes}
              onUpdate={onUpdateChip}
              onUpdateLabel={onUpdateChipLabel}
              onRemove={onRemoveChip}
              onRestore={onRestoreChip}
              onAdd={onAddChip}
            />
          )}
        </div>
      </ScrollArea>

      {/* CTA bar mobile */}
      <div className="md:hidden absolute bottom-0 left-0 right-0 z-40 p-4 bg-gradient-to-t from-background via-background/95 to-transparent">
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="block w-full">
              <Button
                size="default"
                className="w-full shadow-md"
                onClick={onGenerate}
                disabled={!canGenerate}
                isLoading={isProcessing}
              >
                {!isProcessing && <Sparkles className="h-4 w-4" />}
                {isProcessing ? COPY.loading.generating : "Gerar personas"}
              </Button>
            </span>
          </TooltipTrigger>
          {disabledReason && (
            <TooltipContent side="top">{disabledReason}</TooltipContent>
          )}
        </Tooltip>
      </div>
    </>
  );
}
