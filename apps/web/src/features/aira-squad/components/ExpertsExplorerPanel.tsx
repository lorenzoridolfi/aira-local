import { useEffect, useMemo, useState } from "react";
import { FileText, Folder, FolderOpen } from "lucide-react";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Badge } from "@aira/ui/components/badge";
import { ArtifactTree, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { generateAvatar } from "@/lib/avatar";
import { expertAvatarSrc } from "../lib/expert-avatar";
import { squadExpertIds } from "../lib/squad";
import {
  SQ,
  EX,
  PEX,
  PG,
  PUSER,
  PFILE,
  skillsGroupId,
  skillNodeId,
  FOLDER,
  FILE,
  openSquadIdOf,
  selectionToNodeId,
  selectionToPerfilNodeId,
  toggleTreeOpen,
} from "../lib/squad-tree";
import { PERSONA_PROFILE_FILE, resolvePersonaUsers } from "../lib/persona-profile";
import { AvatarGroup } from "@/features/synthetic-users/components/persona-card-helpers";
import type { Expert, ExpertSkill, ExpertSquad, ExplorerSelection, ProfilesTab } from "../types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

interface ExpertsExplorerPanelProps {
  squads: ExpertSquad[];
  experts: Expert[];
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  /** Time aberto por padrão (o sugerido/confirmado no flow). */
  activeSquadId?: string;
}

// ── Slots de ícone (resolvidos no adapter; o ArtifactTree é agnóstico) ──

/** Ícone de pasta que reflete o estado aberto (espelha o folder/folder-open
    dos galhos antigos). */
function folderIcon(open: boolean) {
  const Icon = open ? FolderOpen : Folder;
  return <Icon className="size-3 shrink-0 text-muted-foreground" />;
}

const fileIcon = <FileText className="size-3 shrink-0" />;

const expertAvatar = (expert: Expert) => (
  <img src={expertAvatarSrc(expert)} alt="" className="size-4 shrink-0 rounded-full bg-muted" />
);

// ── Builders de TreeNode[] compartilhados pelas duas árvores ──

/** Subárvore de habilidades de um expert (Times ou Perfis): a pasta
    "Habilidades" → skill → arquivos/pastas. O ícone de pasta segue `openIds`. */
function buildSkillsGroup(
  expertNodeId: string,
  expertId: string,
  skills: ExpertSkill[],
  openIds: ReadonlySet<string>,
): TreeNode {
  const groupId = skillsGroupId(expertNodeId);
  return {
    id: groupId,
    name: "Instrumentos",
    kind: "folder",
    icon: folderIcon(openIds.has(groupId)),
    children: skills.map((skill) => buildSkillNode(expertNodeId, expertId, skill, openIds)),
  };
}

function buildSkillNode(
  expertNodeId: string,
  expertId: string,
  skill: ExpertSkill,
  openIds: ReadonlySet<string>,
): TreeNode {
  const nodeId = skillNodeId(expertNodeId, skill.id);
  const files: TreeNode[] = skill.files.map((file) => ({
    id: FILE(nodeId, file),
    name: file,
    kind: "file",
    icon: fileIcon,
    source: { kind: "artifact", expertId, skillId: skill.id, folder: null, file } satisfies ExplorerSelection,
  }));
  const folders: TreeNode[] = skill.folders.map((folder) => {
    const folderNodeId = FOLDER(nodeId, folder.name);
    return {
      id: folderNodeId,
      name: folder.name,
      kind: "folder",
      icon: folderIcon(openIds.has(folderNodeId)),
      children: folder.files.map((file) => ({
        id: FILE(folderNodeId, file),
        name: file,
        kind: "file",
        icon: fileIcon,
        source: {
          kind: "artifact",
          expertId,
          skillId: skill.id,
          folder: folder.name,
          file,
        } satisfies ExplorerSelection,
      })),
    };
  });
  return {
    id: nodeId,
    name: skill.name,
    kind: "skill",
    icon: folderIcon(openIds.has(nodeId)),
    source: { kind: "skill", expertId, skillId: skill.id } satisfies ExplorerSelection,
    children: [...files, ...folders],
  };
}

// ── Árvore Times: squad → expert (avatar) → Habilidades → … ──

function buildSquadNodes(
  squads: ExpertSquad[],
  experts: Expert[],
  openIds: ReadonlySet<string>,
): TreeNode[] {
  return squads.map((squad) => {
    const members = squad.members
      .map((member) => ({
        expert: experts.find((e) => e.id === member.expertId),
        skillIds: member.skillIds,
      }))
      .filter((m): m is { expert: Expert; skillIds: string[] } => !!m.expert);
    return {
      id: SQ(squad.id),
      name: squadShortName(squad.name),
      kind: "squad",
      // Contagem de experts do time — badge na extremidade direita da linha
      // (o slot `meta` fica após o corpo flex-1). Só nos nós de squad (topo).
      meta: (
        <Badge variant="default" size="2xs" aria-label={`${members.length} experts`}>
          {members.length}
        </Badge>
      ),
      source: { kind: "squad", squadId: squad.id } satisfies ExplorerSelection,
      children: members.map(({ expert, skillIds }) =>
        buildSquadExpertNode(squad.id, expert, skillIds, openIds),
      ),
    };
  });
}

function buildSquadExpertNode(
  squadId: string,
  expert: Expert,
  skillIds: string[],
  openIds: ReadonlySet<string>,
): TreeNode {
  const expertNodeId = EX(squadId, expert.id);
  // Sob um time, só as habilidades habilitadas naquele time.
  const skills = expert.skills.filter((skill) => skillIds.includes(skill.id));
  return {
    id: expertNodeId,
    name: expert.name,
    kind: "expert",
    icon: expertAvatar(expert),
    source: { kind: "expert", expertId: expert.id } satisfies ExplorerSelection,
    children: [buildSkillsGroup(expertNodeId, expert.id, skills, openIds)],
  };
}

// ── Árvore Perfis: expert/persona no topo (sem squad) ──

function buildPerfilExpertNode(expert: Expert, openIds: ReadonlySet<string>): TreeNode {
  const expertNodeId = PEX(expert.id);
  // Na aba Perfis, o catálogo completo de habilidades do expert.
  return {
    id: expertNodeId,
    name: expert.name,
    kind: "expert",
    icon: expertAvatar(expert),
    source: { kind: "expert", expertId: expert.id } satisfies ExplorerSelection,
    children: [buildSkillsGroup(expertNodeId, expert.id, expert.skills, openIds)],
  };
}

function buildPersonaNode(group: PersonaGroup): TreeNode {
  // Personas individuais do grupo (referência de /personas) — cada uma com
  // avatar; o nó é uma folha (seleciona o perfil inline ao clicar).
  const userNodes: TreeNode[] = resolvePersonaUsers(group).map((user) => ({
    id: PUSER(group.id, user.id),
    name: user.nome,
    kind: "file",
    icon: (
      <img
        src={generateAvatar({
          seed: user.nome,
          sexo: user.sexo as "Feminino" | "Masculino",
          idade: user.idade,
        })}
        alt=""
        className="size-4 shrink-0 rounded-full bg-muted"
      />
    ),
    source: { kind: "persona-user", personaGroupId: group.id, userId: user.id } satisfies ExplorerSelection,
  }));
  return {
    id: PG(group.id),
    name: group.label,
    kind: "folder",
    // AvatarGroup (mesma marca dos cards) no lugar do ícone de pasta.
    icon: <AvatarGroup id={group.id} size="sm" className="-mx-0.5 shrink-0" />,
    children: [
      ...userNodes,
      {
        id: PFILE(group.id, PERSONA_PROFILE_FILE),
        name: PERSONA_PROFILE_FILE,
        kind: "file",
        icon: fileIcon,
        source: {
          kind: "persona-file",
          personaGroupId: group.id,
          file: PERSONA_PROFILE_FILE,
        } satisfies ExplorerSelection,
      },
    ],
  };
}

/** onActivate comum às duas árvores: nós-pasta só (re)selecionam ao ABRIR
    (espelha o `if (next) onSelect(...)` dos accordions antigos — fechar não
    mexe na seleção); folhas sempre selecionam. `openIds` é o estado PRÉ-toggle. */
function activateNode(
  node: TreeNode,
  openIds: ReadonlySet<string>,
  onSelect: (selection: ExplorerSelection) => void,
) {
  const sel = node.source as ExplorerSelection | undefined;
  if (!sel) return;
  if (node.children?.length && openIds.has(node.id)) return;
  onSelect(sel);
}

/**
 * Painel lateral da aba Times — árvore navegável sobre o ArtifactTree do DS:
 * Time → expert → Habilidades → habilidade → anexos (raiz + subpastas).
 * Selecionar expert mostra o perfil à direita; selecionar anexo renderiza o
 * preview do artefato. Squad e expert são accordions exclusivos; a expansão é
 * controlada (openIds) para aplicar a exclusividade e o auto-open por seleção
 * externa.
 */
export function ExpertsExplorerPanel({
  squads,
  experts,
  selection,
  onSelect,
  activeSquadId,
}: ExpertsExplorerPanelProps) {
  const [openIds, setOpenIds] = useState<Set<string>>(() =>
    activeSquadId ? new Set([SQ(activeSquadId)]) : new Set(),
  );

  // Expert vindo da seleção (inclui skill/artifact, que carregam o expertId).
  const selectedExpertId =
    selection?.kind === "expert" ||
    selection?.kind === "skill" ||
    selection?.kind === "artifact"
      ? selection.expertId
      : null;

  // Selecionar um expert fora da árvore (ex.: card no detalhe do time) expande
  // o squad que o contém — exclusivo, sem mexer no que já estava aberto nele.
  useEffect(() => {
    if (!selectedExpertId) return;
    const squad = squads.find((t) => squadExpertIds(t).includes(selectedExpertId));
    if (squad) {
      setOpenIds((prev) => (prev.has(SQ(squad.id)) ? prev : new Set([SQ(squad.id)])));
    }
  }, [selectedExpertId, squads]);

  const treeNodes = useMemo(
    () => buildSquadNodes(squads, experts, openIds),
    [squads, experts, openIds],
  );
  const selectedId = selectionToNodeId(selection, openSquadIdOf(openIds));

  return (
    <aside className="flex h-full w-[260px] shrink-0 flex-col border-r border-border">
      <ScrollArea className="flex-1 min-h-0">
        {/* pt-6 alinha o 1º item com o topo do 1º card (grid usa p-6). */}
        <div className="px-3 pb-3 pt-6">
          <ArtifactTree
            nodes={treeNodes}
            mode="navigate"
            size="xs"
            openIds={openIds}
            onToggleOpen={(id) => setOpenIds((prev) => toggleTreeOpen(prev, id))}
            selectedId={selectedId}
            onActivate={(node) => activateNode(node, openIds, onSelect)}
          />
        </div>
      </ScrollArea>
    </aside>
  );
}

interface ExpertsListPanelProps {
  experts: Expert[];
  /** Grupos de personas sintéticas (referência de /personas). */
  personaGroups?: PersonaGroup[];
  /** Aba ativa — dirige o que o painel mostra (controle único, no overview). */
  profileTab: ProfilesTab;
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  /** Expert aberto por padrão (o selecionado no flow). */
  activeExpertId?: string;
  /** Volta à visão geral (todos os cards) — torna o label "Perfis" clicável. */
  onResetSelection?: () => void;
  /** Exibe o icon button de busca na linha "Perfis" (filtra a lista). */
  searchable?: boolean;
  /** Exibe o icon button de criar na linha "Perfis". */
  onCreateExpert?: () => void;
}

/**
 * Painel lateral da aba Perfis — árvore navegável sobre o ArtifactTree do DS,
 * dirigida pelas tabs do overview (controle único de categoria). Experts/
 * Stakeholders: expert → Habilidades → habilidade → anexos. Personas: grupo →
 * [personas individuais, perfil-completo.md]. Expert e grupo de persona são
 * accordions exclusivos no seu eixo; a expansão é controlada (openIds).
 */
export function ExpertsListPanel({
  experts,
  personaGroups = [],
  profileTab,
  selection,
  onSelect,
  activeExpertId,
  onResetSelection,
  searchable = false,
  onCreateExpert,
}: ExpertsListPanelProps) {
  const [openIds, setOpenIds] = useState<Set<string>>(() =>
    activeExpertId ? new Set([PEX(activeExpertId)]) : new Set(),
  );

  // Listas por papel (eixo `kind`): expert (default) vs stakeholder. A aba
  // ativa decide qual entra no painel.
  const expertsList = useMemo(
    () => experts.filter((e) => (e.kind ?? "expert") === "expert"),
    [experts],
  );
  const stakeholdersList = useMemo(
    () => experts.filter((e) => e.kind === "stakeholder"),
    [experts],
  );

  // Item vindo da seleção (skill/artifact carregam o expertId).
  const selectedExpertId =
    selection?.kind === "expert" ||
    selection?.kind === "skill" ||
    selection?.kind === "artifact"
      ? selection.expertId
      : null;
  const selectedPersonaId =
    selection?.kind === "persona-file" || selection?.kind === "persona-user"
      ? selection.personaGroupId
      : null;

  // Selecionar fora da lista (ex.: card na visão geral) abre o accordion
  // correspondente — exclusivo no seu eixo, sem fechar o do outro.
  useEffect(() => {
    if (!selectedExpertId) return;
    setOpenIds((prev) =>
      prev.has(PEX(selectedExpertId)) ? prev : toggleTreeOpen(prev, PEX(selectedExpertId)),
    );
  }, [selectedExpertId]);
  useEffect(() => {
    if (!selectedPersonaId) return;
    setOpenIds((prev) =>
      prev.has(PG(selectedPersonaId)) ? prev : toggleTreeOpen(prev, PG(selectedPersonaId)),
    );
  }, [selectedPersonaId]);

  const treeNodes = useMemo<TreeNode[]>(() => {
    if (profileTab === "expert") return expertsList.map((e) => buildPerfilExpertNode(e, openIds));
    if (profileTab === "stakeholder")
      return stakeholdersList.map((e) => buildPerfilExpertNode(e, openIds));
    return personaGroups.map((g) => buildPersonaNode(g));
  }, [profileTab, expertsList, stakeholdersList, personaGroups, openIds]);

  const selectedId = selectionToPerfilNodeId(selection);

  // Props reservadas para a linha "Perfis" (busca/criar) — ainda não usadas aqui.
  void onResetSelection;
  void searchable;
  void onCreateExpert;

  return (
    <aside className="flex h-full w-[260px] shrink-0 flex-col border-r border-border">
      <ScrollArea className="flex-1 min-h-0">
        {/* pt-6 alinha o 1º item com o topo do 1º card (grid usa p-6). */}
        <div className="px-3 pb-3 pt-6">
          <ArtifactTree
            nodes={treeNodes}
            mode="navigate"
            size="xs"
            openIds={openIds}
            onToggleOpen={(id) => setOpenIds((prev) => toggleTreeOpen(prev, id))}
            selectedId={selectedId}
            onActivate={(node) => activateNode(node, openIds, onSelect)}
          />
        </div>
      </ScrollArea>
    </aside>
  );
}

/** "Time de Discovery" → "Discovery" — usado onde o contexto já diz "time". */
export function squadShortName(name: string): string {
  const short = name.replace(/^time de\s+/i, "").trim();
  return short.charAt(0).toUpperCase() + short.slice(1);
}
