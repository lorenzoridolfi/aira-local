import type { LucideIcon } from "lucide-react";
import { Zap, History } from "lucide-react";
// CirclePile é ícone custom do projeto (lucide-react 0.487 não o traz) — ver
// components/icons/circle-pile.tsx.
import { CirclePile } from "@/components/icons/circle-pile";
import { GLOSSARY } from "@/lib/ui/glossary";
import designRoom from "@/assets/aira-squad/design-room-square.webp";

interface LibraryOverviewProps {
  /** Vai para a aba Squads. */
  onSquads: () => void;
  /** Vai para a aba Perfis. */
  onProfiles: () => void;
  /** Vai para a aba Sessões. */
  onSessions: () => void;
}

/**
 * Home da biblioteca (/canvas/library): título centralizado + cards de
 * navegação para as três áreas do catálogo.
 */
export function LibraryOverview({
  onSquads,
  onProfiles,
  onSessions,
}: LibraryOverviewProps) {
  const cards: Array<{
    icon: LucideIcon;
    title: string;
    description: string;
    onClick: () => void;
  }> = [
    {
      icon: CirclePile,
      title: "Squads",
      description: "Grupos de experts focados em cada fluxo de trabalho.",
      onClick: onSquads,
    },
    {
      icon: Zap,
      title: "Perfis",
      description: "Experts, stakeholders e personas para apoiar suas tarefas.",
      onClick: onProfiles,
    },
    {
      icon: History,
      title: "Sessões",
      description: "Sessões que os squads já rodaram.",
      onClick: onSessions,
    },
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center px-6 py-16 text-center">
      <h2 className="text-lg font-semibold text-foreground">{GLOSSARY.AI_SQUADS}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Biblioteca de squads, experts e habilidades.
      </p>

      <div className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
        {cards.map((card) => (
          <button
            key={card.title}
            type="button"
            onClick={card.onClick}
            className="group flex items-start gap-2.5 rounded-lg border border-border/60 p-4 text-left transition-colors hover:border-border hover:bg-accent/10"
          >
            <card.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-accent-foreground" />
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-foreground">{card.title}</span>
              <span className="text-xs text-muted-foreground">{card.description}</span>
            </div>
          </button>
        ))}
      </div>

      <img src={designRoom} alt="" className="mt-8 w-full max-w-sm" loading="lazy" />
    </div>
  );
}
