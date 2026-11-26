/**
 * squad-tree — lógica pura das árvores da feature aira-squad (Times e Agentes)
 * sobre o ArtifactTree do DS.
 *
 * Ids hierárquicos (path-like) dão duas coisas de graça: unicidade dos nós na
 * árvore e poda por prefixo no accordion. O JSX (ícones/avatares) vive no
 * componente; aqui ficam só ids, política de expansão e mapeamento de seleção
 * — tudo puro e testável.
 *
 *   Times:  sq:<squad>/ex:<expert>/skills/sk:<skill>/d:<pasta>/f:<arquivo>
 *   Agentes: pex:<expert>/skills/sk:<skill>/…   |   pg:<grupo>/user:<id> | /file:<n>
 */

import type { ExplorerSelection } from "../types";

// ── Segmentos compartilhados, a partir do nó do expert (Times ou Agentes) ──
/** O repertório do agente — só ENDEREÇO, não existe mais como nó na árvore: a
    pasta "Repertório" saiu e `Métodos`/`Dossiês` penduram direto no expert. O id
    continua `/skills` porque é prefixo de tudo que mora dentro, e a poda de
    subárvore do `toggleTreeOpen` depende disso. */
export const skillsGroupId = (expertNodeId: string) => `${expertNodeId}/skills`;
/** `Métodos` — os métodos do agente, filho direto do nó do expert. */
export const methodsGroupId = (expertNodeId: string) =>
  `${skillsGroupId(expertNodeId)}/metodos`;
/** `Dossiês` — o material de referência que ele pode abrir, irmão de `Métodos`. */
export const dossiersGroupId = (expertNodeId: string) =>
  `${skillsGroupId(expertNodeId)}/dossies`;
/* Sob `métodos`, não sob o repertório direto: o id precisa ser prefixado pela
   pasta que o contém, ou fechar "Métodos" deixaria os filhos no `openIds`. */
export const skillNodeId = (expertNodeId: string, skillId: string) =>
  `${methodsGroupId(expertNodeId)}/sk:${skillId}`;
/** Um dossiê sob `Dossiês`. Mesmo motivo do prefixo acima: fechar a pasta tem
    de podar os filhos dela do `openIds`. */
export const DOSSIER_DOC = (expertNodeId: string, docId: string) =>
  `${dossiersGroupId(expertNodeId)}/doc:${docId}`;
export const FOLDER = (skillNodeId: string, folder: string) => `${skillNodeId}/d:${folder}`;
export const FILE = (parentNodeId: string, file: string) => `${parentNodeId}/f:${file}`;

// ── Árvore Times: squad → expert → … ──
export const SQ = (squadId: string) => `sq:${squadId}`;
export const EX = (squadId: string, expertId: string) => `${SQ(squadId)}/ex:${expertId}`;
export const SK = (squadId: string, expertId: string, skillId: string) =>
  skillNodeId(EX(squadId, expertId), skillId);

// ── Árvore Agentes: expert/persona no topo (sem squad) ──
export const PEX = (expertId: string) => `pex:${expertId}`;
export const PG = (groupId: string) => `pg:${groupId}`;
export const PUSER = (groupId: string, userId: number | string) => `${PG(groupId)}/user:${userId}`;

/** Squad aberto no topo da árvore Times (accordion exclusivo) ou null. */
export function openSquadIdOf(open: ReadonlySet<string>): string | null {
  for (const id of open) if (!id.includes("/") && id.startsWith("sq:")) return id.slice(3);
  return null;
}

/**
 * Próximo conjunto de nós abertos ao alternar `id`. Política:
 *  - nó de topo (1 segmento: sq:/pex:/pg:) é accordion EXCLUSIVO entre os irmãos
 *    do MESMO tipo (mesmo prefixo até ":"), preservando topos de outro tipo
 *    (ex.: abrir um expert não fecha um grupo de persona aberto em outra aba);
 *  - expert sob um squad (sq:X/ex:Y) é exclusivo entre os experts do squad;
 *  - Habilidades, skill e pasta são toggles INDEPENDENTES.
 * Fechar um nó poda a subárvore dele. Sempre devolve um novo Set.
 */
export function toggleTreeOpen(open: ReadonlySet<string>, id: string): Set<string> {
  const isOpen = open.has(id);
  const withoutSubtree = (base: string) =>
    new Set([...open].filter((x) => x !== base && !x.startsWith(`${base}/`)));
  const segments = id.split("/");

  // Topo (sq:/pex:/pg:) — exclusivo entre irmãos do mesmo tipo.
  if (segments.length === 1) {
    if (isOpen) return withoutSubtree(id);
    const kind = id.slice(0, id.indexOf(":") + 1); // "sq:" | "pex:" | "pg:"
    const next = new Set([...open].filter((x) => !x.startsWith(kind)));
    next.add(id);
    return next;
  }
  // Expert sob um squad (sq:X/ex:Y) — exclusivo entre os experts do squad.
  if (segments.length === 2 && segments[1].startsWith("ex:")) {
    if (isOpen) return withoutSubtree(id);
    const squad = segments[0];
    const next = new Set([...open].filter((x) => !x.startsWith(`${squad}/ex:`)));
    next.add(squad);
    next.add(id);
    return next;
  }
  // Habilidades / skill / pasta — toggle independente.
  return isOpen ? withoutSubtree(id) : new Set([...open, id]);
}

/** Id do nó da árvore TIMES correspondente à seleção, resolvido no contexto do
    squad aberto. undefined = sem realce (ou seleção fora desta árvore). */
export function selectionToNodeId(
  selection: ExplorerSelection | null | undefined,
  openSquadId: string | null,
): string | undefined {
  if (!selection) return undefined;
  if (selection.kind === "squad") return SQ(selection.squadId);
  if (!openSquadId) return undefined;
  if (selection.kind === "expert") return EX(openSquadId, selection.expertId);
  if (selection.kind === "skill") return SK(openSquadId, selection.expertId, selection.skillId);
  if (selection.kind === "artifact") {
    const skill = SK(openSquadId, selection.expertId, selection.skillId);
    const parent = selection.folder ? FOLDER(skill, selection.folder) : skill;
    return FILE(parent, selection.file);
  }
  if (selection.kind === "dossier") {
    return DOSSIER_DOC(EX(openSquadId, selection.expertId), selection.docId);
  }
  return undefined;
}

/** Id do nó-RAIZ da árvore PERFIS: o agente, ou a persona, a que a seleção
    pertence. A COLUNA DOS AGENTES realça por ele, não por
    `selectionToAgentNodeId` — abrir um método não pode apagar o realce do
    agente dono dele, que está na coluna ao lado. A persona não tem repertório,
    então a raiz dela é ela mesma. */
export function selectionToAgentRootNodeId(
  selection: ExplorerSelection | null | undefined,
): string | undefined {
  if (!selection) return undefined;
  /* Toda seleção que carrega `expertId` é do agente: o perfil e o repertório. */
  if ("expertId" in selection) return PEX(selection.expertId);
  if (selection.kind === "persona-user") {
    return PUSER(selection.personaGroupId, selection.userId);
  }
  return undefined;
}

/** Id do nó da árvore PERFIS correspondente à seleção. Expert/persona são
    endereçáveis no topo, então não precisa de contexto. undefined = sem realce
    (ou seleção fora desta árvore, ex.: squad). */
export function selectionToAgentNodeId(
  selection: ExplorerSelection | null | undefined,
): string | undefined {
  if (!selection) return undefined;
  if (selection.kind === "expert") return PEX(selection.expertId);
  if (selection.kind === "skill") return skillNodeId(PEX(selection.expertId), selection.skillId);
  if (selection.kind === "artifact") {
    const skill = skillNodeId(PEX(selection.expertId), selection.skillId);
    const parent = selection.folder ? FOLDER(skill, selection.folder) : skill;
    return FILE(parent, selection.file);
  }
  if (selection.kind === "dossier") {
    return DOSSIER_DOC(PEX(selection.expertId), selection.docId);
  }
  if (selection.kind === "persona-user") return PUSER(selection.personaGroupId, selection.userId);
  return undefined;
}

/* ── Árvore de Perfis anterior, ainda viva ─────────────────────────────────
   O `ExpertsExplorerPanel` segue no app ao lado do `AgentsExplorerPanel`. Ele
   endereça o arquivo de perfil de um grupo de personas (`persona-file`), nó que
   a árvore de Agentes não tem mais. Os dois resolvedores usam o MESMO
   `skillNodeId`, então o realce continua batendo com os nós que cada painel
   monta. Some junto com os `Experts*`, quando a unificação acontecer. */

/** Arquivo de perfil consolidado sob o nó do grupo de personas. */
export const PFILE = (groupId: string, file: string) => `${PG(groupId)}/file:${file}`;

/** @deprecated Use `selectionToAgentNodeId`. Resolvedor da árvore de Perfis,
    com o nó `persona-file` que só ela tem. */
export function selectionToPerfilNodeId(
  selection: ExplorerSelection | null | undefined,
): string | undefined {
  if (selection?.kind === "persona-file") return PFILE(selection.personaGroupId, selection.file);
  return selectionToAgentNodeId(selection);
}

