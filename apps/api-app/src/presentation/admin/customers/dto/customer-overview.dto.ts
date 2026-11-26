import type { FeatureFlag } from '../../../../domain/shared/feature-flag.types';

export interface TenantKpisDto {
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
}

export interface PaymentInfoDto {
  status: 'ok' | 'pending' | 'overdue' | 'card_declined' | 'trial';
  nextRenewalAt: string | null;
}

export interface PlanInfoDto {
  id: string;
  name: string;
  seats: number;
  tokens: number;
  storageGb: number;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
}

export interface OverviewMemberDto {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastAccessAt: string | null;
  source: 'customer' | 'mjv';
  /** Só nas linhas `source: 'mjv'`: o `id` delas é o da ATRIBUIÇÃO, e as rotas
   *  `/customers/:id/mjv-members/:mjvUserId/*` pedem o usuário MJV. Sem ele o
   *  front mandava a linha para `/members/:memberId` e tomava MEMBER_NOT_FOUND. */
  mjvUserId?: string;
  featureFlags?: FeatureFlag[] | null;
}

export interface CustomerOverviewDto {
  kpis: TenantKpisDto;
  payment: PaymentInfoDto;
  plan: PlanInfoDto | null;
  members: OverviewMemberDto[];
}
