import type { FeatureFlag } from '@/features/tenants/types';

export type { FeatureFlag };

export interface Member {
  id: string;
  full_name: string;
  email: string;
  /** 4 roles canônicos (kebab-case). Em listas de tenant cliente, só
   *  customer-*; em listas da equipe interna MJV, só mjv-*. */
  role: "customer-admin" | "customer-member" | "mjv-admin" | "mjv-member";
  avatar_url?: string;
  /** ISO datetime do último login. `null` = **nunca acessou**, e só isso.
   *
   *  ⚠️ Já dizia "(convite pendente)" aqui, e a tela acreditou: a lista
   *  renderizava um badge "convite pendente" para todo membro sem data. Desde a
   *  D-CLA-01 isso é impossível — quem tem convite pendente não vira `User` e
   *  portanto não é um `Member`; ele é um `PendingInvitation` (logo abaixo). */
  last_access_at?: string | null;
  /** 'active' = login liberado; 'inactive' = bloqueado, mas histórico preservado. */
  status: "active" | "inactive";
  /** Feature flags por membro. `null` = todas habilitadas (default permissivo). */
  feature_flags?: FeatureFlag[] | null;
  /** Só em consultor MJV alocado no cliente, vindo do overview: ali o `id` é o
   *  da ATRIBUIÇÃO, e as rotas `/mjv-members/:mjvUserId/*` pedem o usuário. */
  mjv_user_id?: string;
}

/**
 * Convite pendente, como o api-app devolve em
 * `GET /app/admin/organization/invitations` e
 * `GET /app/admin/customers/:id/invitations`.
 *
 * ⚠️ **Um tipo só para os dois contratos, de propósito.** As duas telas (Visão
 * geral do cliente e drill-in MJV) leem a MESMA resposta por fontes diferentes;
 * declarar duas vezes faria as duas divergirem na primeira mudança do backend.
 *
 * `expiresAt` é instante ISO cru — a validade restante ("expira em 3 dias") é
 * derivada na renderização. Não existe campo de token aqui, e não é omissão: o
 * DTO do backend também não tem, porque quem lista convites não é a pessoa
 * convidada.
 */
export interface PendingInvitation {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  createdAt: string;
  invitedBy: string | null;
}

export interface Execution {
  id: string;
  study_name: string;
  date: string;
  duration: string;
  status: "concluido" | "erro" | "em_andamento";
}

export interface AIModel {
  id: string;
  provider: string;
  name: string;
  apiKey: string;
  baseUrl: string;
  maxTokens: number;
  enabled: boolean;
}
