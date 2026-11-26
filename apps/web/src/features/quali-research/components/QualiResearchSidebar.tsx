import { Users } from "lucide-react";
import type { WizardStep } from "../types";
import { STEP_ORDER } from "../types";
import type { ReviewGroup, GroupObjective } from "@/providers/ReviewContext";
import {
  SidebarShell,
  SidebarSection,
  SidebarStepItem,
  type SidebarStepItemState,
} from "@/components/shared/sidebar";

interface QualiResearchSidebarProps {
  currentStep: WizardStep;
  completed: Set<WizardStep>;
  selectedGroups: ReviewGroup[];
  template?: string;
  projectName?: string;
  groupObjectives?: GroupObjective[];
  onEditStep: (step: WizardStep) => void;
}

const STEP_LABELS: Record<WizardStep, string> = {
  personas: "Personas",
  template: "Template",
  objectives: "Objetivo",
};

export function QualiResearchSidebar({
  currentStep,
  completed,
  selectedGroups,
  template,
  projectName,
  groupObjectives,
  onEditStep,
}: QualiResearchSidebarProps) {
  const getState = (step: WizardStep): SidebarStepItemState => {
    if (step === currentStep) return "active";
    if (completed.has(step)) return "completed";
    return "disabled";
  };

  const getSummary = (step: WizardStep) => {
    if (step === "personas" && selectedGroups.length > 0) {
      return (
        <ul className="flex flex-col gap-1 text-xs leading-relaxed">
          {selectedGroups.map((g) => (
            <li key={g.id} className="flex items-start gap-1.5 text-foreground">
              <Users className="size-3.5 shrink-0 text-muted-foreground mt-0.5" />
              <span className="font-medium shrink-0">{g.personaIds?.length ?? 0}</span>
              <span className="break-words min-w-0">{g.label}</span>
            </li>
          ))}
        </ul>
      );
    }
    if (step === "template" && template) {
      return (
        <div className="flex flex-col gap-2">
          {projectName && <SidebarSection label="Pesquisa">{projectName}</SidebarSection>}
          <SidebarSection label="Template">{template}</SidebarSection>
        </div>
      );
    }
    if (step === "objectives" && groupObjectives?.length) {
      const filled = groupObjectives.filter((o) => o.objetivo.trim()).length;
      return (
        <p className="text-xs">
          {filled} de {groupObjectives.length} {groupObjectives.length === 1 ? "grupo" : "grupos"} com objetivo definido
        </p>
      );
    }
    return undefined;
  };

  return (
    <SidebarShell contentClassName="gap-0" ariaLabel="Etapas da pesquisa">
      {STEP_ORDER.map((step, index) => {
        const state = getState(step);
        return (
          <SidebarStepItem
            key={step}
            label={STEP_LABELS[step]}
            state={state}
            summary={state === "completed" ? getSummary(step) : undefined}
            onEdit={state === "completed" ? () => onEditStep(step) : undefined}
            isFirst={index === 0}
            isLast={index === STEP_ORDER.length - 1}
          />
        );
      })}
    </SidebarShell>
  );
}

