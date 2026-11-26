import { useState } from "react";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Textarea } from "@aira/ui/components/textarea";
import { Label } from "@aira/ui/components/label";
import { Badge } from "@aira/ui/components/badge";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { GroupHeader } from "@/features/review/components/GroupHeader";
import { COPY } from "@/lib/ui/copy";
import { MOBILE_CTA_CLEARANCE } from "@/lib/ui/spacing";
import { useReview, type GroupObjective } from "@/providers/ReviewContext";
import { useIsDemoFebraban } from "@/providers/demo-profile";
import { ObjectiveSuggestions } from "../components/ObjectiveSuggestions";
import {
  QuestionariosSalvosMenu,
  type QuestionarioReaproveitado,
} from "../components/QuestionariosSalvosMenu";

const OBJETIVO_MAX_CHARS = 2000;

interface ObjectivesStepProps {
  onRun: () => void;
  isProcessing: boolean;
  /** Geração do questionário em andamento (mutation pending). */
  isGenerating?: boolean;
  /** Usa o questionário de outra pesquisa do cliente no lugar de gerar um. */
  onUsarSalvo?: (questionario: QuestionarioReaproveitado) => void;
}

export function ObjectivesStep({ onRun, isProcessing, isGenerating = false, onUsarSalvo }: ObjectivesStepProps) {
  const { review, setReview } = useReview();
  // Sugestão de objetivo pronta — só o perfil do demo da Febraban a enxerga.
  const isDemoFebraban = useIsDemoFebraban();
  const template = review?.template;
  const objectives = review?.groupObjectives ?? [];

  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editingLabelValue, setEditingLabelValue] = useState("");

  const updateObjective = (groupId: string, patch: Partial<GroupObjective>) => {
    if (!review) return;
    const next = objectives.map((o) => (o.groupId === groupId ? { ...o, ...patch } : o));
    setReview({ ...review, groupObjectives: next });
  };

  const startEditLabel = (o: GroupObjective) => {
    setEditingLabelId(o.groupId);
    setEditingLabelValue(o.nome);
  };

  const saveLabel = (groupId: string) => {
    const trimmed = editingLabelValue.trim();
    if (trimmed) updateObjective(groupId, { nome: trimmed });
    setEditingLabelId(null);
  };

  const allFilled = objectives.length > 0 && objectives.every((o) => o.objetivo.trim().length > 0);
  const busy = isProcessing || isGenerating;
  const criarLabel = busy ? COPY.loading.creatingQuestionnaire : "Criar questionário";

  return (
    <>
      <ScrollArea className="flex-1 h-0 min-h-0">
        <div className={`px-4 sm:px-8 pt-8 ${MOBILE_CTA_CLEARANCE}`}>
          <PageHeader
            title="Defina o objetivo"
            subtitle={
              template ? (
                <Badge variant="default" className="text-[11px] font-normal">
                  {template}
                </Badge>
              ) : undefined
            }
            actions={
              // Em md+ no header; em <md vai pro bottom bar flutuante. O salvo
              // não pede objetivo: o questionário já existe, não há o que gerar.
              <div className="hidden md:flex items-center gap-2">
                {onUsarSalvo && (
                  <QuestionariosSalvosMenu
                    onUsar={onUsarSalvo}
                    disabled={busy || objectives.length === 0}
                  />
                )}
                <Button
                  size="sm"
                  className="shadow-sm disabled:shadow-none"
                  onClick={onRun}
                  disabled={!allFilled || busy}
                  isLoading={busy}
                >
                  {criarLabel}
                </Button>
              </div>
            }
          />

          {objectives.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Selecione pelo menos um grupo de personas no primeiro passo.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-6">
              {objectives.map((o) => {
                return (
                  <section
                    key={o.groupId}
                    className="flex flex-col gap-3"
                  >
                    <GroupHeader
                      label={o.nome}
                      personaCount={0}
                      hideCounts
                      noBorder
                      editingLabel={editingLabelId === o.groupId}
                      editLabelValue={editingLabelValue}
                      onEditLabelChange={setEditingLabelValue}
                      onEditLabelStart={() => startEditLabel(o)}
                      onEditLabelSave={() => saveLabel(o.groupId)}
                      onEditLabelCancel={() => setEditingLabelId(null)}
                    />

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`obj-${o.groupId}`} className="font-normal text-secondary-foreground">
                        Objetivo
                      </Label>
                      <Textarea
                        id={`obj-${o.groupId}`}
                        rows={5}
                        value={o.objetivo}
                        onChange={(e) => updateObjective(o.groupId, { objetivo: e.target.value })}
                        placeholder="Descreva o que você quer investigar com esse grupo."
                        maxLength={OBJETIVO_MAX_CHARS}
                        className="w-full field-sizing-fixed"
                      />
                      {/* Preenche ESTE grupo — um accordion por grupo é o que
                          torna o alvo do card inequívoco. */}
                      {isDemoFebraban && (
                        <ObjectiveSuggestions
                          onPick={(objetivo) => updateObjective(o.groupId, { objetivo })}
                        />
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </ScrollArea>

      {/* CTA bar mobile */}
      <div className="md:hidden absolute bottom-0 left-0 right-0 z-40 p-4 bg-gradient-to-t from-background via-background/95 to-transparent">
        <Button
          size="default"
          className="w-full shadow-md disabled:shadow-none"
          onClick={onRun}
          disabled={!allFilled || busy}
          isLoading={busy}
        >
          {criarLabel}
        </Button>
      </div>
    </>
  );
}
