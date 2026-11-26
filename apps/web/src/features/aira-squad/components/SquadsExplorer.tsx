import type { ReactNode } from "react";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { ExpertsExplorerPanel } from "./ExpertsExplorerPanel";
import { ExpertCard } from "./ExpertCard";
import { SquadCard } from "./SquadCard";
import { ArtifactPreview } from "./ArtifactPreview";
import { SkillView } from "./SkillView";
import { SquadDetail } from "./SquadDetail";
import type { Expert, ExpertSquad, ExplorerSelection } from "../types";

const GRID_CLASS =
  "grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4";

interface SquadsExplorerProps {
  squads: ExpertSquad[];
  experts: Expert[];
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  activeSquadId?: string;
  /** Atalho "Usar este time" no detalhe — omitido esconde a ação (ex.: biblioteca). */
  onUseSquad?: (squadId: string) => void;
  /** Abre o form de edição do time selecionado. Omitido = sem ação. */
  onEditSquad?: (squad: ExpertSquad) => void;
  /** Conteúdo da área de preview quando nada está selecionado. Omitido cai
      no aviso padrão (ex.: aba Times do hub). */
  emptyState?: ReactNode;
}

/**
 * Catálogo navegável de times: árvore (time → expert → habilidades → anexos)
 * + item selecionado renderizado à direita. Usado na aba Times do hub e na
 * biblioteca do Squads.
 */
export function SquadsExplorer({
  squads,
  experts,
  selection,
  onSelect,
  activeSquadId,
  onUseSquad,
  onEditSquad,
  emptyState,
}: SquadsExplorerProps) {
  const squad =
    selection?.kind === "squad"
      ? squads.find((t) => t.id === selection.squadId) ?? null
      : null;
  const expert =
    selection?.kind === "expert" ||
    selection?.kind === "skill" ||
    selection?.kind === "artifact"
      ? experts.find((e) => e.id === selection.expertId) ?? null
      : null;
  const skill =
    (selection?.kind === "artifact" || selection?.kind === "skill") && expert
      ? expert.skills.find((s) => s.id === selection.skillId) ?? null
      : null;

  return (
    <div className="flex h-full min-h-0">
      <ExpertsExplorerPanel
        squads={squads}
        experts={experts}
        selection={selection}
        onSelect={onSelect}
        activeSquadId={activeSquadId}
      />
      {/* Time, habilidade e artefato ocupam a largura disponível; só o
          perfil do expert permanece como card centralizado. */}
      <ScrollArea className="min-w-0 flex-1">
        <div className="flex flex-col gap-4 p-6">
          {selection?.kind === "squad" && squad ? (
            <SquadDetail
              squad={squad}
              experts={experts}
              onUseSquad={onUseSquad}
              onEditSquad={onEditSquad ? () => onEditSquad(squad) : undefined}
              onSelectExpert={(expertId) => onSelect({ kind: "expert", expertId })}
            />
          ) : selection?.kind === "artifact" && expert && skill ? (
            <ArtifactPreview
              expert={expert}
              skill={skill}
              folder={selection.folder}
              file={selection.file}
            />
          ) : selection?.kind === "skill" && expert && skill ? (
            <SkillView expert={expert} skill={skill} />
          ) : selection?.kind === "expert" && expert ? (
            <ExpertCard expert={expert} variant="detail" className="w-full max-w-2xl" />
          ) : emptyState ? (
            emptyState
          ) : (
            <SquadsOverview squads={squads} experts={experts} onSelect={onSelect} />
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

/** Home da aba Times — grade de cards dos times (variante do ExpertCard).
    Clicar abre o detalhe do time, espelhando a visão geral de Perfis. */
function SquadsOverview({
  squads,
  experts,
  onSelect,
}: {
  squads: ExpertSquad[];
  experts: Expert[];
  onSelect: (selection: ExplorerSelection) => void;
}) {
  return squads.length === 0 ? (
    <p className="py-8 text-center text-sm text-muted-foreground">
      Nenhum squad no catálogo ainda.
    </p>
  ) : (
    <div className={GRID_CLASS}>
      {squads.map((squad) => (
        <SquadCard
          key={squad.id}
          squad={squad}
          experts={experts}
          onClick={() => onSelect({ kind: "squad", squadId: squad.id })}
        />
      ))}
    </div>
  );
}
