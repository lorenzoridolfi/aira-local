import { useMemo } from "react";
import {
  Crown, LandPlot, ListChecks, ScanSearch, Lightbulb, MessagesSquare, HeartHandshake,
  Combine, Brain, CircleHelp, Target, LayoutTemplate, MousePointerClick,
  FlaskConical, Gauge, UserCheck, ChartColumn,
  // Fornada inovação — ícones temáticos
  Users, Presentation, HandHeart, Eye, Footprints, ShoppingCart, ShieldCheck,
  Handshake, Telescope, Globe, NotebookPen, FolderOpen, Sparkles, Compass,
  Megaphone, TriangleAlert, Binoculars, TrendingUp, DollarSign, Rocket,
  Briefcase, Map, Network, Workflow, Zap, RotateCcw, CircleCheck, Wrench,
  Split, Link, Store, TrendingDown, Cpu, Route, Scale, Factory,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";
import { expertAvatarSrc, expertBodySrc } from "../lib/expert-avatar";
import { isNotProvided } from "../lib/not-provided";
import type { AgentArchetype, Expert, ExpertSkill, ExpertTone, SkillIconKey } from "../types";

const ARCHETYPE_LABEL: Record<AgentArchetype, string> = {
  "expert": "Expert",
  "thinking-lens": "Lente de pensamento",
  "evaluator": "Avaliador",
  "synthesizer": "Sintetizador",
  "stakeholder": "Stakeholder",
};

/* Tons do círculo de fundo do avatar — Record em escopo de módulo
   (mesmo padrão do TONE_CLASSES do Badge do DS). */
const TONE_BG: Record<ExpertTone, string> = {
  blue: "bg-blue-100 dark:bg-blue-950/60",
  violet: "bg-violet-100 dark:bg-violet-950/60",
  teal: "bg-teal-100 dark:bg-teal-950/60",
  amber: "bg-amber-100 dark:bg-amber-950/60",
  indigo: "bg-indigo-100 dark:bg-indigo-950/60",
  rose: "bg-rose-100 dark:bg-rose-950/60",
};

export const SKILL_ICONS: Record<SkillIconKey, LucideIcon> = {
  // ── Catálogo de design (originais) ──
  checklist: ListChecks,
  critique: ScanSearch,
  ideation: Lightbulb,
  interview: MessagesSquare,
  empathy: HeartHandshake,
  synthesis: Combine,
  brainstorm: Brain,
  hmw: CircleHelp,
  priority: Target,
  wireframe: LayoutTemplate,
  prototype: MousePointerClick,
  concept: FlaskConical,
  metrics: Gauge,
  usability: UserCheck,
  analysis: ChartColumn,
  // ── Fornada inovação (temáticos) ──
  facilitation: Users,
  session: Presentation,
  climate: HandHeart,
  observation: Eye,
  behavior: Footprints,
  purchase: ShoppingCart,
  expertise: FlaskConical,
  validation: ShieldCheck,
  application: Lightbulb,
  alignment: Target,
  stakeholders: Handshake,
  scenarios: Telescope,
  context: Globe,
  capture: NotebookPen,
  organize: FolderOpen,
  lateral: Sparkles,
  question: CircleHelp,
  vision: Compass,
  scoring: ChartColumn,
  leadership: Megaphone,
  risk: TriangleAlert,
  competitive: Binoculars,
  market: TrendingUp,
  finance: DollarSign,
  commercial: Handshake,
  initiative: Rocket,
  portfolio: Briefcase,
  discovery: Map,
  systems: Network,
  patterns: Workflow,
  provocation: Zap,
  reframe: RotateCcw,
  feasibility: CircleCheck,
  implementation: Wrench,
  convergence: Split,
  interdependence: Link,
  retail: Store,
  pressure: TrendingDown,
  tech: Cpu,
  roadmap: Route,
  compliance: Scale,
  production: Factory,
  optimization: Gauge,
};

interface ExpertCardProps {
  expert: Expert;
  /** grid (default): card compacto no padrão PersonaCard; detail: perfil completo. */
  variant?: "grid" | "detail";
  /** Título hierárquico do expert no time (ex.: "Research lead") — coroa no
      canto do card compacto com o título no tooltip. */
  leadTitle?: string;
  /** Restringe as habilidades exibidas (ex.: as habilitadas no time).
      Omitido, mostra o catálogo completo do expert. */
  skillIds?: string[];
  onSkillClick?: (skill: ExpertSkill) => void;
  onClick?: () => void;
  className?: string;
}

export function ExpertCard({
  expert,
  variant = "grid",
  leadTitle,
  skillIds,
  onSkillClick,
  onClick,
  className,
}: ExpertCardProps) {
  // Ilustração oficial do expert; DiceBear para experts criados pelo usuário.
  const avatarSrc = useMemo(() => expertAvatarSrc(expert), [expert]);
  const skills = skillIds
    ? expert.skills.filter((skill) => skillIds.includes(skill.id))
    : expert.skills;

  if (variant === "detail") {
    return (
      <ExpertDetailCard
        expert={expert}
        skills={skills}
        avatarSrc={avatarSrc}
        bodySrc={expertBodySrc(expert)}
        onSkillClick={onSkillClick}
        className={className}
      />
    );
  }

  /* ── Grid: compacto, espelha o PersonaCard ── */
  return (
    <Card
      className={cn(
        "group relative flex h-full cursor-pointer flex-col items-start gap-0 rounded-lg border-border bg-card p-4",
        "transition-all duration-300 hover:border-primary/50 hover:bg-accent/10",
        className,
      )}
      onClick={onClick}
    >
      {/* Tipo + área — badge no canto superior direito com ícone + label de grupo;
          tooltip mantém "Expert" / "Stakeholder". */}
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="absolute right-4 top-4 z-10">
            <Badge
              variant="default"
              className="h-4 gap-1 px-1.5 py-0 text-[10px] font-medium"
            >
              {expert.kind === "stakeholder" ? (
                <LandPlot className="size-3" />
              ) : (
                <Zap className="size-3" />
              )}
              {expert.group}
            </Badge>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          {expert.kind === "stakeholder" ? "Stakeholder" : "Expert"}
        </TooltipContent>
      </Tooltip>
      {/* Topo: só o avatar; coroa de lead sobreposta no canto. */}
      <div className="relative mb-3 w-fit">
        <div className={cn("flex size-10 items-center justify-center overflow-hidden rounded-full", TONE_BG[expert.tone])}>
          <img
            src={avatarSrc}
            alt={expert.name}
            className={expert.avatarUrl ? "size-full object-cover" : "size-8"}
          />
        </div>
        {leadTitle && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full border-2 border-[oklch(100%_0_0)] bg-amber-500 text-white dark:border-[oklch(21%_0.006_285.885)]">
                <Crown className="size-3" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">Lead do squad</TooltipContent>
          </Tooltip>
        )}
      </div>
      {/* Nome + papel visíveis no card. (Lead sem cargo cai no nome + coroa.) */}
      <CardTitle size="sm" lines={1}>
        {isNotProvided(leadTitle) ? expert.name : (leadTitle ?? expert.name)}
      </CardTitle>
      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{expert.role}</p>
      {/* Rodapé: habilidades. */}
      {skills.length > 0 && (
        <div className="mt-auto w-full pt-2">
          <SkillIconChips
            skills={skills}
            className="flex-wrap"
            chipClassName="group-hover:border-primary/30"
          />
        </div>
      )}
    </Card>
  );
}

/**
 * Habilidades como ícones — nome no tooltip. Informativo (não clicável);
 * compartilhado entre o ExpertCard e a revisão da triagem (SquadPlanReview).
 */
export function SkillIconChips({
  skills,
  className,
  chipClassName,
}: {
  skills: ExpertSkill[];
  className?: string;
  chipClassName?: string;
}) {
  return (
    <div className={cn("flex items-center gap-1", className)}>
      {skills.map((skill) => {
        const Icon = SKILL_ICONS[skill.icon];
        return (
          <Tooltip key={skill.id}>
            <TooltipTrigger asChild>
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors",
                  chipClassName,
                )}
              >
                <Icon className="size-3.5" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">{skill.name}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

/* ── Detail: perfil completo no modo explorar — imagem de corpo inteiro à
   esquerda do grupo de conteúdo (fallback: avatar circular quando não há
   ilustração oficial, ex.: expert criado pelo usuário). ── */
function ExpertDetailCard({
  expert,
  skills,
  avatarSrc,
  bodySrc,
  onSkillClick,
  className,
}: {
  expert: Expert;
  skills: ExpertSkill[];
  avatarSrc: string;
  bodySrc: string | null;
  onSkillClick?: (skill: ExpertSkill) => void;
  className?: string;
}) {
  return (
    <article
      className={cn(
        "flex flex-col gap-6 rounded-2xl border border-border/50 bg-card p-6 sm:flex-row",
        className,
      )}
    >
      {/* Imagem do expert — corpo inteiro, sem fundo. No desktop é absolute
          pra NÃO inflar a linha: o conteúdo define a altura e a imagem só a
          preenche (object-contain), capada ao topo do conteúdo → base do
          último card de habilidade. */}
      {bodySrc ? (
        <div className="relative flex shrink-0 justify-center sm:w-52">
          <img
            src={bodySrc}
            alt={expert.name}
            className="h-64 w-auto object-contain sm:absolute sm:inset-0 sm:h-full sm:w-full"
            loading="lazy"
          />
        </div>
      ) : (
        <div className={cn("mx-auto flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-full sm:mx-0", TONE_BG[expert.tone])}>
          <img src={avatarSrc} alt={expert.name} className="size-24" />
        </div>
      )}

      {/* Grupo de conteúdo — à direita da imagem */}
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-[10px] font-medium tracking-wide text-muted-foreground">
            {expert.kind === "stakeholder" ? "Stakeholders" : "Experts"}
          </p>
          <Heading variant="h4" as="h3">
            {expert.name}
          </Heading>
          <p className="text-sm text-foreground/80">{expert.role}</p>
          <p className="mt-1 text-sm text-muted-foreground">{expert.description}</p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {expert.archetype && (
            <Badge variant="outline" size="xs">
              {ARCHETYPE_LABEL[expert.archetype]}
            </Badge>
          )}
          {expert.group && (
            <Badge variant="secondary" size="xs">
              {expert.group}
            </Badge>
          )}
          {expert.traits.map((trait) => (
            <Badge key={trait} variant="default" size="xs">
              {trait}
            </Badge>
          ))}
        </div>

        <div className="flex flex-col gap-2 border-t border-border/50 pt-4">
          <p className="text-[10px] font-medium tracking-wide text-muted-foreground">Instrumentos</p>
          <div className="grid grid-cols-3 gap-2">
            {skills.map((skill) => {
              const Icon = SKILL_ICONS[skill.icon];
              return (
                <Tooltip key={skill.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onSkillClick?.(skill)}
                      className="flex flex-col items-center gap-1.5 rounded-lg border border-border p-2.5 text-center transition-colors hover:border-primary/40 hover:bg-accent/5"
                    >
                      <Icon className="size-5 text-muted-foreground" />
                      <span className="text-[11px] leading-tight text-foreground">{skill.name}</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[220px]">
                    {skill.description}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </div>
    </article>
  );
}
