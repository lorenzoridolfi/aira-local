import { useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { PersonaCard } from "@/features/synthetic-users/components/PersonaCard";
import { PersonaExplorerModal } from "@/features/synthetic-users/components/PersonaExplorerModal";
import { ExpertsListPanel } from "./ExpertsExplorerPanel";
import { ExpertCard } from "./ExpertCard";
import { ArtifactPreview } from "./ArtifactPreview";
import { SkillView } from "./SkillView";
import { PersonaProfilePreview } from "./PersonaProfilePreview";
import { PersonaUserPreview } from "./PersonaUserPreview";
import { resolvePersonaUsers } from "../lib/persona-profile";
import type { Expert, ExplorerSelection, ProfilesTab } from "../types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

const GRID_CLASS =
  "grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4";

interface ExpertsExplorerProps {
  experts: Expert[];
  /** Grupos de personas sintéticas (referência de /personas). */
  personaGroups?: PersonaGroup[];
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  /** Volta à visão geral (todos os cards) ao clicar no label "Perfis". */
  onResetSelection?: () => void;
  /** Abre o form de edição do perfil (expert/stakeholder) selecionado. */
  onEditExpert?: (expert: Expert) => void;
  /** Busca na linha "Perfis" do painel (filtra a lista). */
  searchable?: boolean;
  /** Icon button de criar expert na linha "Perfis" do painel. */
  onCreateExpert?: () => void;
  /** Aba ativa (controlada pelo header) — filtra a galeria e o painel. */
  profileTab: ProfilesTab;
  /** Conteúdo da área de preview quando nada está selecionado. Omitido cai
      na visão geral com todos os cards de perfil. */
  emptyState?: ReactNode;
}

/**
 * Catálogo navegável de Perfis: painel lateral em três seções (Experts,
 * Stakeholders, Personas Sintéticas) + item selecionado renderizado à
 * direita. As personas referenciam /personas (fonte única). Usado na aba
 * Perfis da biblioteca.
 */
export function ExpertsExplorer({
  experts,
  personaGroups = [],
  selection,
  onSelect,
  profileTab,
  onResetSelection,
  onEditExpert,
  searchable,
  onCreateExpert,
  emptyState,
}: ExpertsExplorerProps) {
  // Persona aberta no PersonaExplorerModal: o grupo + (opcional) a persona
  // individual em foco. Modal único, acionado pelo card e pela árvore.
  const [viewedPersona, setViewedPersona] = useState<{
    group: PersonaGroup;
    userId?: string;
  } | null>(null);
  const openPersonaModal = (group: PersonaGroup, userId?: string) =>
    setViewedPersona({ group, userId });

  const expertId =
    selection?.kind === "expert" ||
    selection?.kind === "skill" ||
    selection?.kind === "artifact"
      ? selection.expertId
      : null;
  const expert = expertId ? experts.find((e) => e.id === expertId) ?? null : null;
  const skill =
    (selection?.kind === "artifact" || selection?.kind === "skill") && expert
      ? expert.skills.find((s) => s.id === selection.skillId) ?? null
      : null;
  const personaGroup =
    selection?.kind === "persona-file"
      ? personaGroups.find((g) => g.id === selection.personaGroupId) ?? null
      : null;
  // Persona individual selecionada na árvore → perfil renderizado inline.
  const personaUserGroup =
    selection?.kind === "persona-user"
      ? personaGroups.find((g) => g.id === selection.personaGroupId) ?? null
      : null;
  const personaUser =
    selection?.kind === "persona-user" && personaUserGroup
      ? resolvePersonaUsers(personaUserGroup).find((u) => u.id === selection.userId) ??
        null
      : null;

  return (
    <div className="flex h-full min-h-0">
      <ExpertsListPanel
        experts={experts}
        personaGroups={personaGroups}
        profileTab={profileTab}
        selection={selection}
        onSelect={onSelect}
        activeExpertId={selection?.kind === "expert" ? selection.expertId : undefined}
        onResetSelection={onResetSelection}
        searchable={searchable}
        onCreateExpert={onCreateExpert}
      />
      {/* Habilidade e artefato ocupam a largura disponível; só o perfil do
          expert permanece como card centralizado (mesmo padrão do Times). */}
      <ScrollArea className="min-w-0 flex-1">
        <div className="flex flex-col gap-4 p-6">
          {selection?.kind === "artifact" && expert && skill ? (
            <ArtifactPreview
              expert={expert}
              skill={skill}
              folder={selection.folder}
              file={selection.file}
            />
          ) : selection?.kind === "skill" && expert && skill ? (
            <SkillView expert={expert} skill={skill} />
          ) : selection?.kind === "expert" && expert ? (
            /* Editar sempre visível no canto do card — icon ghost button xs
               (rótulo no tooltip + aria-label, já que é só ícone). */
            <div className="relative w-full max-w-2xl">
              {onEditExpert && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Editar"
                      onClick={() => onEditExpert(expert)}
                      className="absolute right-3 top-3 z-10"
                    >
                      <Pencil />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="left">Editar</TooltipContent>
                </Tooltip>
              )}
              <ExpertCard
                expert={expert}
                variant="detail"
                className="w-full"
                onSkillClick={(s) =>
                  onSelect({ kind: "skill", expertId: expert.id, skillId: s.id })
                }
              />
            </div>
          ) : selection?.kind === "persona-file" && personaGroup ? (
            <PersonaProfilePreview group={personaGroup} />
          ) : selection?.kind === "persona-user" && personaUser ? (
            <PersonaUserPreview user={personaUser} />
          ) : emptyState ? (
            emptyState
          ) : (
            <ProfilesOverview
              experts={experts}
              personaGroups={personaGroups}
              onSelect={onSelect}
              profileTab={profileTab}
              onOpenPersonaModal={openPersonaModal}
            />
          )}
        </div>
      </ScrollArea>

      {/* Explorer das personas do grupo — acionado pelo card e pela árvore;
          abre focado na persona clicada (initialUserId). */}
      <PersonaExplorerModal
        open={!!viewedPersona}
        onOpenChange={(open) => !open && setViewedPersona(null)}
        cluster={viewedPersona?.group ?? null}
        users={viewedPersona ? resolvePersonaUsers(viewedPersona.group) : undefined}
        initialUserId={viewedPersona?.userId}
      />
    </div>
  );
}

/** Galeria do overview de Perfis — cards da aba ativa (a aba vive no header).
    Experts/Stakeholders abrem o perfil ao clicar; persona abre o explorer
    modal. */
function ProfilesOverview({
  experts,
  personaGroups,
  onSelect,
  profileTab,
  onOpenPersonaModal,
}: {
  experts: Expert[];
  personaGroups: PersonaGroup[];
  onSelect: (selection: ExplorerSelection) => void;
  profileTab: ProfilesTab;
  onOpenPersonaModal: (group: PersonaGroup) => void;
}) {
  if (profileTab === "persona") {
    return personaGroups.length === 0 ? (
      <EmptyTab>Nenhuma persona sintética gerada ainda.</EmptyTab>
    ) : (
      <div className={GRID_CLASS}>
        {personaGroups.map((group) => (
          <PersonaCard
            key={group.id}
            cluster={group}
            isSelected={false}
            selectable={false}
            onClick={onOpenPersonaModal}
            onToggleSelection={() => {}}
          />
        ))}
      </div>
    );
  }

  // Perfis sem `kind` contam como "expert" (default).
  const visibleExperts = experts.filter((e) => (e.kind ?? "expert") === profileTab);
  return visibleExperts.length === 0 ? (
    <EmptyTab>Nenhum perfil nesta categoria ainda.</EmptyTab>
  ) : (
    <div className={GRID_CLASS}>
      {visibleExperts.map((expert) => (
        <ExpertCard
          key={expert.id}
          expert={expert}
          onClick={() => onSelect({ kind: "expert", expertId: expert.id })}
        />
      ))}
    </div>
  );
}

function EmptyTab({ children }: { children: ReactNode }) {
  return (
    <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
  );
}
