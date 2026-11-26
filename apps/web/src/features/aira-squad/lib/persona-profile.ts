/**
 * Helpers das personas sintéticas dentro do Squads.
 *
 * A aba "Personas" da seção Agentes referencia os grupos já gerados em
 * /personas (MOCK_PERSONA_GROUPS), fonte única, sem duplicar. Desde 14/09 ela
 * lista as PESSOAS, não os grupos: persona é variante de agente, e agente é um
 * indivíduo. O grupo segue existindo como o lugar de onde a pessoa veio, e é
 * isso que o card diz abaixo do nome.
 */
import { MOCK_USERS } from "@/mocks"; // @mock
import { generateAvatar } from "@/lib/avatar";
import type { PersonaProfile } from "@/features/users/types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

/** Uma persona e o grupo de /personas a que ela pertence. */
export interface PersonaMember {
  user: PersonaProfile;
  group: PersonaGroup;
}

/** A persona na grade e no arquivo: o grupo e a pessoa, porque o id da pessoa só é
    único dentro do grupo. A barra não aparece em slug de agente, então as duas
    seleções dividem o mesmo conjunto de marcados. */
export const chaveDaPersona = ({ group, user }: { group: { id: string }; user: { id: string } }) =>
  `${group.id}/${user.id}`;

/**
 * As personas de um grupo, por `clusterId` ou, na falta dele, por `persona_ids`.
 *
 * Grupo sem ninguém vinculado não tem ninguém. A heurística antiga (a do
 * `SyntheticUsersGrid`) caía em TODAS as personas do mock, o que servia a um
 * modal de um grupo só; numa lista de indivíduos ela repetiria o mock inteiro
 * a cada grupo vazio.
 */
function membrosDoGrupo(group: PersonaGroup): PersonaProfile[] {
  const byClusterId = MOCK_USERS.filter((u) => u.clusterId === group.id);
  if (byClusterId.length > 0) return byClusterId;
  const ids = new Set(group.persona_ids ?? []);
  return MOCK_USERS.filter((u) => ids.has(u.id));
}

/** As personas dos grupos, uma a uma, na ordem dos grupos. */
export function personasDosGrupos(groups: readonly PersonaGroup[]): PersonaMember[] {
  return groups.flatMap((group) => membrosDoGrupo(group).map((user) => ({ user, group })));
}

/** Os grupos que as personas trazem, sem repetir e na ordem em que aparecem.
    É deles que sai a barra de grupos da aba Personas: grupo sem ninguém na
    lista (vazio, ou fora da busca) não vira aba. */
export function gruposDasPersonas(personas: readonly PersonaMember[]): PersonaGroup[] {
  const porId = new Map<string, PersonaGroup>();
  for (const { group } of personas) if (!porId.has(group.id)) porId.set(group.id, group);
  return [...porId.values()];
}

/** O avatar DiceBear da persona: a mesma semente em toda superfície que a mostra. */
export function personaAvatarSrc(user: PersonaProfile): string {
  return generateAvatar({ seed: user.nome, sexo: user.sexo, idade: user.idade });
}

/* ── Superfície anterior, ainda viva ───────────────────────────────────────
   Os componentes `Experts*` (ExpertsExplorer, ExpertsExplorerPanel,
   PersonaProfilePreview) continuam no app ao lado dos `Agents*` trazidos com
   o Estúdio. Enquanto os dois convivem, os três exports abaixo seguem sendo
   os deles — inclusive o fallback "grupo sem vínculo → todas as personas",
   que a lista de indivíduos nova deliberadamente não tem.
   Some junto com os `Experts*`, quando a unificação acontecer. */

/** Perfil consolidado do grupo (renderiza inline na área de preview). */
export const PERSONA_PROFILE_FILE = "perfil-completo.md";

/** Resolve as personas (PersonaProfile) de um grupo — por clusterId ou
    persona_ids; fallback para todas. Mesma heurística do SyntheticUsersGrid. */
export function resolvePersonaUsers(group: PersonaGroup): PersonaProfile[] {
  const byClusterId = MOCK_USERS.filter((u) => u.clusterId === group.id);
  if (byClusterId.length > 0) return byClusterId;
  const ids = new Set(group.persona_ids ?? []);
  return ids.size > 0 ? MOCK_USERS.filter((u) => ids.has(u.id)) : MOCK_USERS;
}

/** Contagem de participantes do grupo (sample_count → persona_ids → 0). */
export function personaSampleCount(group: PersonaGroup): number {
  return group.sample_count ?? group.persona_ids?.length ?? group.participantes ?? 0;
}
