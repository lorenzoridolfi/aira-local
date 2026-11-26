// @mock — remove when real API is connected.
// Tabelas planejadas no backend (per design doc §2.1):
//   - mjv_member_assignment (mjv_user_id, tenant_id) — M:N
//   - mjv_member_attrs (mjv_user_id, can_publish)
//   - workspace_member (workspace_id, user_id, added_at, added_by)
//   - user_feature_revoke (user_id, tenant_id, feature_key)
//   - permission_audit_log (id, actor_id, target_id, change_kind, payload, created_at)
//
// Esses mocks alimentam Fase 0 da §3.4 (hooks de permissão + panels do
// accordion). Mutations operam só em memória (sem persistência cross-session).

import type { AppRole, FeatureKey } from '@/providers/AuthProvider';

/* ── MJV team (mjv-admin + mjv-members) ──────────────────────────────────── */

export interface MjvTeamMember {
  id: string;
  full_name: string;
  email: string;
  app_role: Extract<AppRole, 'mjv-admin' | 'mjv-member'>;
  /** Tenants visíveis ao mjv-member (lista de autorização). Vazio = sem acesso. */
  mjv_scope_tenants?: string[];
  /** Pode publicar artefatos finais nos tenants atribuídos. Default false. */
  mjv_can_publish?: boolean;
  /** Pode criar e editar squads (a área de construção do /canvas/squads).
      Concedido pelo mjv-admin. Default false. O mjv-admin sempre pode — não usa
      este campo (a decisão vive em `canManageSquad`). */
  mjv_can_edit_squad?: boolean;
  last_access_at?: string | null;
  /** 'active' = login liberado; 'inactive' = bloqueado, histórico preservado. */
  status: 'active' | 'inactive';
}

export const MOCK_MJV_TEAM: MjvTeamMember[] = [
  {
    id: 'user-mjv-admin-bruno',
    full_name: 'Bruno Lima',
    email: 'bruno.lima@mjv.com.br',
    app_role: 'mjv-admin',
    // mjv-admin tem acesso a todos os clientes por definição (§5.1 admin-mjv-flow);
    // não tem scope (campo é exclusivo de mjv-member).
    mjv_can_publish: true,
    last_access_at: '2026-05-11T09:12:00.000Z',
    status: 'active',
  },
  {
    id: 'user-mjv-member-carla',
    full_name: 'Carla Pereira',
    email: 'carla.pereira@mjv.com.br',
    app_role: 'mjv-member',
    mjv_scope_tenants: ['tenant-itau', 'tenant-vibra'],
    mjv_can_publish: false,
    last_access_at: '2026-05-10T17:43:00.000Z',
    status: 'active',
  },
  {
    id: 'user-mjv-member-diego',
    full_name: 'Diego Santos',
    email: 'diego.santos@mjv.com.br',
    app_role: 'mjv-member',
    mjv_scope_tenants: ['tenant-bradesco'],
    mjv_can_publish: true,
    last_access_at: '2026-05-09T11:05:00.000Z',
    status: 'active',
  },
  {
    id: 'user-mjv-member-elisa',
    full_name: 'Elisa Almeida',
    email: 'elisa.almeida@mjv.com.br',
    app_role: 'mjv-member',
    mjv_scope_tenants: [],
    mjv_can_publish: false,
    last_access_at: null,
    status: 'active',
  },
  {
    id: 'user-mjv-member-paula',
    full_name: 'Paula Andrade',
    email: 'paula.andrade@mjv.com.br',
    app_role: 'mjv-member',
    mjv_scope_tenants: [],
    mjv_can_publish: false,
    last_access_at: '2026-02-20T08:30:00.000Z',
    status: 'inactive',
  },
];

/* ── workspace_member ─────────────────────────────────────────────────────── */

export interface WorkspaceMember {
  workspace_id: string;
  user_id: string;
  added_at: string;
  added_by: string;
}

export const MOCK_WORKSPACE_MEMBERS: WorkspaceMember[] = [
  {
    workspace_id: 'ws-itau-jornada-cx',
    user_id: '2',
    added_at: '2026-04-22T10:00:00.000Z',
    added_by: 'user-customer-admin-ana',
  },
  {
    workspace_id: 'ws-itau-jornada-cx',
    user_id: '3',
    added_at: '2026-04-25T14:30:00.000Z',
    added_by: 'user-customer-admin-ana',
  },
  {
    workspace_id: 'ws-itau-colab',
    user_id: '2',
    added_at: '2026-05-02T09:15:00.000Z',
    added_by: 'user-customer-admin-ana',
  },
];

/* ── user_feature_revoke ──────────────────────────────────────────────────── */

export interface FeatureRevoke {
  user_id: string;
  tenant_id: string;
  feature_key: FeatureKey;
  revoked_at: string;
  revoked_by: string;
}

export const MOCK_FEATURE_REVOKES: FeatureRevoke[] = [
  {
    user_id: '3', // Marina Oliveira (customer-member)
    tenant_id: 'tenant-itau',
    feature_key: 'personas_sinteticas',
    revoked_at: '2026-05-05T16:20:00.000Z',
    revoked_by: 'user-customer-admin-ana',
  },
];

/* ── member usage stats (alimenta MemberAuditPanel — §3.7) ────────────────── */

export interface MemberStats {
  user_id: string;
  personas_created: number;
  quali_runs: number;
  workspaces_created: number;
  /** Custo IA atribuído ao user no mês corrente (BRL). */
  ai_cost_brl: number;
}

export const MOCK_MEMBER_STATS: MemberStats[] = [
  { user_id: '1', personas_created: 12, quali_runs: 4, workspaces_created: 3, ai_cost_brl: 540 },
  { user_id: '2', personas_created: 8, quali_runs: 2, workspaces_created: 1, ai_cost_brl: 320 },
  { user_id: '3', personas_created: 3, quali_runs: 0, workspaces_created: 0, ai_cost_brl: 85 },
  { user_id: 'user-mjv-admin-bruno', personas_created: 24, quali_runs: 9, workspaces_created: 5, ai_cost_brl: 1240 },
  { user_id: 'user-mjv-member-carla', personas_created: 11, quali_runs: 3, workspaces_created: 2, ai_cost_brl: 460 },
  { user_id: 'user-mjv-member-diego', personas_created: 6, quali_runs: 1, workspaces_created: 1, ai_cost_brl: 180 },
];

/* ── permission_audit_log ─────────────────────────────────────────────────── */

export type PermissionChangeKind =
  | 'feature_revoked'
  | 'feature_granted'
  | 'workspace_added'
  | 'workspace_removed'
  | 'role_promoted'
  | 'role_demoted'
  | 'tenant_assigned'
  | 'tenant_unassigned'
  | 'can_publish_toggled';

export interface PermissionAuditEvent {
  id: string;
  actor_id: string;            // quem fez a mudança
  actor_name: string;          // denormalizado pra UI sem join
  target_id: string;           // user cuja permissão mudou
  change_kind: PermissionChangeKind;
  /** Detalhes específicos do tipo de mudança (feature_key, workspace_id, tenant_id, etc.) */
  payload: Record<string, unknown>;
  created_at: string;
}

export const MOCK_AUDIT_LOG: PermissionAuditEvent[] = [
  {
    id: 'audit-001',
    actor_id: 'user-customer-admin-ana',
    actor_name: 'Ana Costa',
    target_id: '3',
    change_kind: 'feature_revoked',
    payload: { feature_key: 'personas_sinteticas', tenant_id: 'tenant-itau' },
    created_at: '2026-05-05T16:20:00.000Z',
  },
  {
    id: 'audit-003',
    actor_id: 'user-customer-admin-ana',
    actor_name: 'Ana Costa',
    target_id: '2',
    change_kind: 'workspace_added',
    payload: { workspace_id: 'ws-itau-colab', workspace_name: 'Colab' },
    created_at: '2026-05-02T09:15:00.000Z',
  },
  {
    id: 'audit-004',
    actor_id: 'user-mjv-admin-bruno',
    actor_name: 'Bruno Lima',
    target_id: 'user-mjv-member-carla',
    change_kind: 'tenant_assigned',
    payload: { tenant_id: 'tenant-vibra', tenant_name: 'Vibra' },
    created_at: '2026-04-28T13:00:00.000Z',
  },
  {
    id: 'audit-005',
    actor_id: 'user-mjv-admin-bruno',
    actor_name: 'Bruno Lima',
    target_id: 'user-mjv-member-diego',
    change_kind: 'can_publish_toggled',
    payload: { new_value: true },
    created_at: '2026-04-30T10:45:00.000Z',
  },
];
