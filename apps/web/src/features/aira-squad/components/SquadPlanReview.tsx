import { useMemo, useState } from "react";
import { Crown, Plus, Shapes } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { Popover, PopoverContent, PopoverTrigger } from "@aira/ui/components/popover";
import { Switch } from "@aira/ui/components/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";
import { expertAvatarSrc } from "../lib/expert-avatar";
import { isNotProvided } from "../lib/not-provided";
import { squadFinalDeliverable, squadSkillsFor } from "../lib/squad";
import { SkillIconChips } from "./AgentCard";
import type { Expert, ExpertSkill, ExpertSquad } from "../types";

interface SquadPlanReviewProps {
  squad: ExpertSquad;
  /** Catálogo completo — usado para resolver membros e listar adicionáveis. */
  experts: Expert[];
  /** Experts listados na tarefa (membros do time + adicionados pelo usuário). */
  memberIds: string[];
  /** Subconjunto de memberIds ativo na tarefa. */
  activeIds: string[];
  onToggleExpert: (expertId: string) => void;
  onAddExpert: (expertId: string) => void;
  /** Trava a edição (após a confirmação da revisão). */
  disabled?: boolean;
  /** Modo informativo (modal): só a ficha dos experts — sem switches, sem
      "Adicionar expert", sem nome/wrapper de card (o dialog já é a superfície). */
  readOnly?: boolean;
}

/**
 * Revisão do plano sugerido pela triagem. O sistema define os entregáveis:
 * o time gera 1 entregável final, consolidado pelo lead (card fixo na linha
 * dele); as habilidades dos demais experts são processo — cada uma gera um
 * .md que documenta e acumula no raciocínio (ícones informativos, os mesmos
 * do card de expert). O usuário só ajusta quem participa.
 */
export function SquadPlanReview({
  squad,
  experts,
  memberIds,
  activeIds,
  onToggleExpert,
  onAddExpert,
  disabled = false,
  readOnly = false,
}: SquadPlanReviewProps) {
  const [addOpen, setAddOpen] = useState(false);

  const members = useMemo(
    () =>
      memberIds
        .map((id) => experts.find((e) => e.id === id))
        .filter((e): e is Expert => !!e),
    [memberIds, experts],
  );

  const addable = useMemo(
    () => experts.filter((e) => !memberIds.includes(e.id)),
    [experts, memberIds],
  );

  const finalDeliverable = useMemo(
    () => squadFinalDeliverable(squad, experts),
    [squad, experts],
  );

  // Experts — lead com o entregável final; demais com switch (read-only: sem switch).
  const rows = (
    <div className="flex w-full flex-col gap-1.5">
      {members.map((expert) => {
        const isLead = expert.id === squad.leadId;
        return (
          <ExpertPlanRow
            key={expert.id}
            expert={expert}
            skills={squadSkillsFor(squad, expert)}
            leadTitle={isLead ? squad.leadTitle : undefined}
            finalSkill={isLead ? finalDeliverable?.skill ?? null : null}
            isActive={readOnly || activeIds.includes(expert.id)}
            disabled={disabled}
            readOnly={readOnly}
            onToggleExpert={() => onToggleExpert(expert.id)}
          />
        );
      })}
    </div>
  );

  // Modo informativo (modal): só as linhas, sem chrome de card, nome ou adicionar.
  if (readOnly) return rows;

  return (
    <Card className="flex w-full flex-col gap-4 rounded-2xl border-border/50 p-5">
      {/* Time — o sistema já definiu os entregáveis; aqui só se ajusta quem participa */}
      <p className="min-w-0 truncate text-sm font-medium text-foreground">{squad.name}</p>

      {rows}

      {/* Adicionar expert fora da lista sugerida */}
      <Popover open={addOpen} onOpenChange={setAddOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || addable.length === 0}
            className="self-start text-muted-foreground"
          >
            <Plus className="size-3.5" />
            Adicionar expert
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="max-h-72 w-72 overflow-y-auto p-1.5">
          <p className="px-2.5 py-1.5 text-[10px] font-medium tracking-wide text-muted-foreground">
            Experts do catálogo
          </p>
          {addable.map((expert) => (
            <button
              key={expert.id}
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent/10"
              onClick={() => {
                onAddExpert(expert.id);
                setAddOpen(false);
              }}
            >
              <img
                src={expertAvatarSrc(expert)}
                alt=""
                className="size-6 shrink-0 rounded-full bg-muted"
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm text-foreground">{expert.name}</span>
                <span className="truncate text-[11px] text-muted-foreground">
                  {expert.role}
                </span>
              </span>
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </Card>
  );
}

/** Linha de um expert no plano. Lead: perfil de lead (cargo como nome, coroa
    como ícone) + card fixo do entregável final do time. Demais: habilidades
    de processo como ícones informativos + switch de participação. */
function ExpertPlanRow({
  expert,
  skills,
  leadTitle,
  finalSkill,
  isActive,
  disabled,
  readOnly,
  onToggleExpert,
}: {
  expert: Expert;
  /** Habilidades do expert no contexto do time (subset de membro ou todas). */
  skills: ExpertSkill[];
  leadTitle?: string;
  /** Entregável final do time (definido pelo sistema) — só na linha do lead. */
  finalSkill: ExpertSkill | null;
  isActive: boolean;
  disabled: boolean;
  /** Modo informativo: mantém o badge do lead, mas oculta o switch. */
  readOnly: boolean;
  onToggleExpert: () => void;
}) {
  const isLead = !!leadTitle;

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border border-border/50 bg-card px-3 py-2 transition-opacity",
        !isActive && "opacity-50",
      )}
    >
      <img
        src={expertAvatarSrc(expert)}
        alt=""
        className="size-8 shrink-0 rounded-full bg-muted"
      />
      {/* Perfil — metade esquerda da linha */}
      <div className="flex w-0 flex-1 flex-col">
        <span className="flex items-center gap-1.5 truncate text-sm text-foreground">
          {/* Lead sem cargo definido (a definir): nome do expert + coroa. */}
          {isLead && isNotProvided(leadTitle) ? expert.name : isLead ? leadTitle : expert.name}
          {isLead && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Crown className="size-3.5 shrink-0 text-muted-foreground" />
              </TooltipTrigger>
              <TooltipContent side="top">Lead do squad</TooltipContent>
            </Tooltip>
          )}
        </span>
        {/* Papel do expert em fonte mínima — descritivo na ficha informativa. */}
        {readOnly && (
          <span className="truncate text-[10px] leading-tight text-muted-foreground">
            {expert.role}
          </span>
        )}
      </div>

      {/* Metade direita, alinhada à direita: habilidades de processo
          (informativas, nome no hover) */}
      <div className="flex w-0 flex-1 items-center justify-end">
        {!isLead && isActive && skills.length > 0 && (
          <SkillIconChips skills={skills} />
        )}
      </div>

      {isLead && finalSkill ? (
        /* Entregável final do time — decisão do sistema, não editável */
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="default" size="xs" className="max-w-56 shrink-0">
              <Shapes className="size-3 shrink-0" />
              <span className="truncate">{finalSkill.name}</span>
            </Badge>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[220px]">
            {finalSkill.description}
          </TooltipContent>
        </Tooltip>
      ) : readOnly ? null : (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Switch
                checked={isActive}
                disabled={disabled}
                onCheckedChange={onToggleExpert}
                aria-label={
                  isActive ? `Desativar ${expert.name}` : `Ativar ${expert.name}`
                }
              />
            </span>
          </TooltipTrigger>
          <TooltipContent side="left">
            {isActive ? "Desativar nesta tarefa" : "Ativar nesta tarefa"}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
