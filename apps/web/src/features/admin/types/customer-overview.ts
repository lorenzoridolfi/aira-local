import type { Member } from '@/features/settings/types';
import type { FeatureFlag } from '@/features/tenants/types';

export interface OverviewMember {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastAccessAt: string | null;
  source: 'customer' | 'mjv';
  /** Só nas linhas `source: 'mjv'` — o `id` delas é o da atribuição. */
  mjvUserId?: string;
  featureFlags?: FeatureFlag[] | null;
}

export interface CustomerOverviewData {
  kpis: {
    membersUsed: number;
    seatsLimit: number;
    workspacesUsed: number;
    aiTokensConsumed: number;
    aiTokensLimit: number;
    aiTokensBreakdown: {
      chat: number;
      personasSinteticas: number;
      pesquisaQuali: number;
      airaInsights: number;
      radarTrends: number;
      /** Motor do AI Squad (operações `squad_*` do ledger de uso). */
      aiSquad: number;
    };
    storageUsedGb: number;
    storageLimitGb: number;
    aiCostBrl: number;
    mrrBrl: number;
    marginBrl: number;
    healthScore: number;
    personasThisMonth: number;
    interviewsThisMonth: number;
    pendingInvites: number;
    activeJobs: number;
  };
  payment: {
    status: 'ok' | 'pending' | 'overdue' | 'card_declined' | 'trial';
    nextRenewalAt: string | null;
  };
  plan: {
    id: string;
    name: string;
    seats: number;
    tokens: number;
    storageGb: number;
    monthlyPrice: number | null;
    yearlyPrice: number | null;
  } | null;
  members: OverviewMember[];
}

export function overviewMemberToMember(m: OverviewMember): Member {
  return {
    id: m.id,
    full_name: m.name,
    email: m.email,
    role: m.role as Member['role'],
    status: m.status === 'disabled' ? 'inactive' : 'active',
    last_access_at: m.lastAccessAt,
    feature_flags: m.featureFlags ?? null,
    ...(m.source === 'mjv' && m.mjvUserId ? { mjv_user_id: m.mjvUserId } : {}),
  };
}
