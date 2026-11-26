/**
 * Helpers puros do modelo time → membros → habilidades.
 *
 * No modelo v2 (.tasks/aira-squad/14), a habilidade do expert É o seu modelo
 * de entregável; o time define quais habilidades cada membro usa nele.
 */

import type { DeliveryItem, Expert, ExpertSkill, ExpertSquad } from "../types";

/** Ids dos experts do time, na ordem de exibição. */
export function squadExpertIds(squad: ExpertSquad): string[] {
  return squad.members.map((member) => member.expertId);
}

/** Habilidades habilitadas para o expert neste time ([] se não é membro). */
export function memberSkillIds(squad: ExpertSquad, expertId: string): string[] {
  return squad.members.find((m) => m.expertId === expertId)?.skillIds ?? [];
}

/**
 * Habilidades do expert no contexto do time, na ordem do catálogo do expert.
 * Convidado (não membro, ex.: adicionado na triagem) participa com todas.
 */
export function squadSkillsFor(squad: ExpertSquad, expert: Expert): ExpertSkill[] {
  const member = squad.members.find((m) => m.expertId === expert.id);
  if (!member) return expert.skills;
  return expert.skills.filter((skill) => member.skillIds.includes(skill.id));
}

/** Artefatos (arquivos) que uma habilidade gera — conteúdo das subpastas. */
export function skillArtifacts(skill: ExpertSkill): string[] {
  return skill.folders.flatMap((folder) => folder.files);
}

/**
 * Entregável final do time: cada tarefa gera exatamente 1, consolidado pelo
 * lead. Decisão do sistema (não editável): a 1ª habilidade do lead no time
 * — a ordem do `skillIds` do lead define qual é.
 */
export function squadFinalDeliverable(
  squad: ExpertSquad,
  experts: Expert[],
): DeliveryItem | null {
  const lead = experts.find((e) => e.id === squad.leadId);
  const skill = lead ? squadSkillsFor(squad, lead)[0] : undefined;
  return lead && skill ? { expert: lead, skill } : null;
}

/**
 * Documentação de processo da tarefa: cada habilidade dos experts ativos
 * gera um .md que documenta e acumula no raciocínio (não é entregável
 * final). Exclui a habilidade que vira o entregável final do time.
 */
export function squadProcessDocs(
  squad: ExpertSquad,
  experts: Expert[],
  expertIds: string[],
): DeliveryItem[] {
  const final = squadFinalDeliverable(squad, experts);
  return expertIds
    .map((id) => experts.find((e) => e.id === id))
    .filter((e): e is Expert => !!e)
    .flatMap((expert) =>
      squadSkillsFor(squad, expert).map((skill) => ({ expert, skill })),
    )
    .filter(
      // Sem entregável final (`final` null), `final?.…` é undefined e nenhum par
      // expert/habilidade casa — tudo passa, como quando o lead não resolve.
      (item) =>
        item.expert.id !== final?.expert.id ||
        item.skill.id !== final?.skill.id,
    );
}
