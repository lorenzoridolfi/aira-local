export type MembersSource = 'customer' | 'mjv-team';

export interface MembersActions {
  canChangeRole: boolean;
  canDeactivate: boolean;
  canRemove: boolean;
  canInvite: boolean;
  /** Rebaixar, desativar e remover o ÚNICO customer-admin ativo, com
      confirmação, em vez de ver a ação bloqueada. Só o mjv-admin no drill-in
      do cliente (D1 de `mjv-admin-gerencia-membros-do-cliente`); o backend
      aplica a mesma regra pelo caller. */
  canOverrideLastAdmin?: boolean;
  /** Agir sobre o consultor MJV alocado (linha com `mjv_user_id`): role e
      status do usuário MJV — globais — e "remover do cliente", que desfaz só
      a alocação. Só o mjv-admin no drill-in do cliente (D4). */
  canManageMjvConsultants?: boolean;
}

export interface MembersPermissions {
  source: MembersSource;
  actions: MembersActions;
}

export type ClienteMembersVariant =
  | 'commercial'
  | 'operational'
  | 'mjv-member'
  | 'customer-admin';

// Mapeia o variant do drill-in pra fonte de dados + permissões de ação.
//
//   commercial     — drill-in MJV: mjv-admin operando um tenant cliente.
//                    Customer-* members, todas ações disponíveis, inclusive
//                    sobre o último customer-admin ativo (com confirmação).
//   operational    — mjv-admin no drill-in interno (equipe MJV).
//                    mjv-* members, todas ações disponíveis (regra de singleton aplicada no backend).
//   mjv-member     — mjv-member num tenant do seu scope.
//                    Customer-* members, read-only (sem promover/desativar/remover/convidar).
//   customer-admin — o cliente na PRÓPRIA organização (Visão geral).
//                    Customer-* members; desativar fica de fora — RN-OAM-009/D3 mantém
//                    desabilitar e reabilitar exclusivos do mjv-admin, e o backend
//                    devolve 403 nesses handlers.
export const permissionsForVariant = (
  variant: ClienteMembersVariant,
): MembersPermissions => {
  switch (variant) {
    case 'operational':
      return {
        source: 'mjv-team',
        actions: {
          canChangeRole: true,
          canDeactivate: true,
          canRemove: true,
          canInvite: true,
        },
      };
    case 'mjv-member':
      return {
        source: 'customer',
        actions: {
          canChangeRole: false,
          canDeactivate: false,
          canRemove: false,
          canInvite: false,
        },
      };
    case 'customer-admin':
      return {
        source: 'customer',
        actions: {
          canChangeRole: true,
          canDeactivate: false,
          canRemove: true,
          canInvite: true,
        },
      };
    case 'commercial':
    default:
      return {
        source: 'customer',
        actions: {
          canChangeRole: true,
          canDeactivate: true,
          canRemove: true,
          canInvite: true,
          canOverrideLastAdmin: true,
          canManageMjvConsultants: true,
        },
      };
  }
};
