// @mock — remove when real API is connected.
//
// ⚠ SEM CONSUMIDOR desde 23/09/2026. O único era `canManageSquad`, e o Squad
// Studio virou mjv-admin puro, e o ramo do mjv-member
// concedido saiu. Este arquivo sobrevive como MODELAGEM da permissão, para
// quando o backend expuser o claim; não é código em uso. Antes de rearmá-lo,
// note que `setSquadEditingGranted` nunca teve tela que o chamasse: reintroduzir
// a concessão exige a UI junto, ou o gate volta a ser promessa falsa.
// Capability "gerir squads" (criar+editar) concedida pelo mjv-admin a um
// mjv-member. Fonte da verdade no front até o backend expor o claim no JWT
// (tabela planejada: mjv_member_attrs.can_edit_squad). Mutação em memória,
// sem persistência cross-session — espelha o padrão de `mjv_can_publish`.
//
// O mjv-admin NÃO entra aqui: ele sempre pode (decisão em `canManageSquad`).
// Este store guarda só a concessão por mjv-member, keyed por `user.id`.

import { MOCK_MJV_TEAM } from './permissions-mock-data';

const grants = new Map<string, boolean>(
  MOCK_MJV_TEAM.filter((m) => m.app_role === 'mjv-member').map((m) => [
    m.id,
    m.mjv_can_edit_squad ?? false,
  ]),
);

/** A concessão do membro. Id desconhecido (ex.: user não-roster) = false. */
export function isSquadEditingGranted(memberId: string | undefined): boolean {
  return memberId ? grants.get(memberId) ?? false : false;
}

/** Liga/desliga a concessão de um membro (mutação em memória). */
export function setSquadEditingGranted(memberId: string, value: boolean): void {
  grants.set(memberId, value);
}
