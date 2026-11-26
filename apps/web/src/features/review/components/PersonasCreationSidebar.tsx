import { PERSONAS_STEP_ORDER, type PersonasWizardStep } from "../types";
import type { Audience } from "@/providers/ReviewContext";
import {
  SidebarShell,
  SidebarSection,
  SidebarStepItem,
  type SidebarStepItemState,
} from "@/components/shared/sidebar";

interface PersonasCreationSidebarProps {
  currentStep: PersonasWizardStep;
  completed: Set<PersonasWizardStep>;
  briefing?: {
    name?: string;
    descricao?: string;
    participantes?: number;
    audience?: Audience;
  };
  attributesCount?: number;
  onEditStep: (step: PersonasWizardStep) => void;
}

const STEP_LABELS: Record<PersonasWizardStep, string> = {
  briefing: "Briefing",
  attributes: "Atributos",
};

export function PersonasCreationSidebar({
  currentStep,
  completed,
  briefing,
  attributesCount,
  onEditStep,
}: PersonasCreationSidebarProps) {
  const getState = (step: PersonasWizardStep): SidebarStepItemState => {
    if (step === currentStep) return "active";
    if (completed.has(step)) return "completed";
    return "disabled";
  };

  const getSummary = (step: PersonasWizardStep) => {
    if (step === "briefing" && briefing) {
      return (
        <div className="flex flex-col gap-2">
          {briefing.audience && (
            <SidebarSection label="Audiência">{briefing.audience.toUpperCase()}</SidebarSection>
          )}
          {briefing.name && <SidebarSection label="Grupo">{briefing.name}</SidebarSection>}
          {briefing.descricao && (
            <SidebarSection label="Perfil">{briefing.descricao}</SidebarSection>
          )}
          {typeof briefing.participantes === "number" && (
            <SidebarSection label="Participantes">{String(briefing.participantes)}</SidebarSection>
          )}
        </div>
      );
    }
    if (step === "attributes" && typeof attributesCount === "number") {
      return (
        <p className="text-xs">
          {attributesCount} {attributesCount === 1 ? "atributo definido" : "atributos definidos"}
        </p>
      );
    }
    return undefined;
  };

  return (
    <SidebarShell contentClassName="gap-0" ariaLabel="Etapas de criação de personas">
      {PERSONAS_STEP_ORDER.map((step, index) => {
        const state = getState(step);
        return (
          <SidebarStepItem
            key={step}
            label={STEP_LABELS[step]}
            state={state}
            summary={state === "completed" ? getSummary(step) : undefined}
            onEdit={state === "completed" ? () => onEditStep(step) : undefined}
            isFirst={index === 0}
            isLast={index === PERSONAS_STEP_ORDER.length - 1}
          />
        );
      })}
    </SidebarShell>
  );
}
