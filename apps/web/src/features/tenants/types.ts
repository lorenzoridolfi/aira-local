export interface FeatureFlag {
  name: string;
  enable: boolean;
}

export type TenantStatus = 'ativo' | 'trial' | 'pausado';

// Quando status='pausado': 'inadimplencia' (billing falhou) ou 'admin'
// (decisão manual do MJV via configs). Em outros estados, ignorar.
export type TenantPausedReason = 'inadimplencia' | 'admin';

export interface TenantAddress {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  paused_reason?: TenantPausedReason;
  /** Plano contratado (P/M/G). Durante trial, vale o trial_plan_id das
   *  configurações globais de billing — não esse campo. */
  plan_id?: 'p' | 'm' | 'g';
  member_count: number;
  workspace_count: number;
  // MVP: todo tenant começa com 10 assentos. Acima de 10 cobra extra por
  // assento (billing futuro). Min hard = member_count (não cortar abaixo
  // do que já está em uso).
  seats_limit: number;
  avatar_url?: string;
  legal_name?: string;
  trade_name?: string;
  cnpj?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: TenantAddress;
  /** Admin responsável: snapshot dos dados do primeiro customer-admin
   *  cadastrado no Create. Editável pelo MJV no Edit. Em produção, isso
   *  deveria ser uma join com `members` filtrada por `role='customer-admin'`
   *  — no MVP, mantemos denormalizado no tenant.
   *  Naming camelCase (memory feedback-naming-conventions). */
  firstAdminName?: string;
  firstAdminEmail?: string;
  /** Quando true, novos convites disparam email automático.
   *  Quando false, MJV/cliente admin precisa enviar manualmente. Default: true. */
  welcome_email_auto?: boolean;
  /** Tools habilitadas pro tenant. Default: todas true.
   *  Controlado pelo MJV no drill-in do cliente. */
  tools_enabled?: TenantToolsEnabled;
  /** Tetos de uso do tenant, definidos pelo mjv-admin no drill-in
   *  (accordion "Capacidade"). Ausente vale tudo ilimitado. */
  capacity_limits?: TenantCapacityLimits;
  /** Cap de armazenamento em GB. Default 15 quando undefined. */
  storage_gb_limit?: number;
  created_at: string;
}

export interface TenantToolsEnabled {
  /** A área inteira de Personas, onde a Pesquisa Quali mora. */
  personas_sinteticas: boolean;
  workspaces: boolean;
  ai_squad: boolean;
  /**
   * Pesquisa Quali. Não é tool, é um recurso dentro de Personas: fica fora de
   * `TOOL_META`, não entra no plano nem na matriz do membro, e desligada não
   * esconde nada, só desabilita os botões de criar pesquisa. Só o mjv-admin a
   * altera (`TenantToolsPanel`). Ausente vale ligada.
   */
  pesquisa_quali?: boolean;
}

/**
 * `tenants.capacity_limits` — o par de `domain/shared/tenant-capacity.types.ts`
 * do api-app. Cada teto conta o total acumulado; `null` vale ilimitado. Por ora
 * só se grava: as features ainda não aplicam os tetos.
 */
export interface TenantCapacityLimits {
  /** Grupos de persona no cliente. */
  personas_grupos_max: number | null;
  /** Personas dentro de um mesmo grupo. */
  personas_por_grupo_max: number | null;
  /** Pesquisas quali no cliente. */
  pesquisas_quali_max: number | null;
}

export interface CreateTenantInput {
  // top-level (obrigatórios)
  name: string;
  slug: string;
  seats_limit: number;
  /** Plano contratado — OPCIONAL: ausente, o cliente nasce sem plano (e sem
   *  tool, D-1) e recebe o plano depois, em Editar cliente. Com is_trial=true
   *  vira o plano vigente após o trial expirar. */
  plan_id?: 'p' | 'm' | 'g';
  /** Inicia o tenant em status='trial'. O plano vigente durante o trial
   *  vem do billing.trialPlanId (config global), não desse campo. */
  is_trial: boolean;
  first_admin_name: string;
  first_admin_email: string;
  send_welcome_email: boolean;
  // opcionais (accordions)
  legal_name?: string;
  trade_name?: string;
  cnpj?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: TenantAddress;
}

export type TenantUpdate = Partial<
  Pick<
    Tenant,
    | 'name'
    | 'avatar_url'
    | 'status'
    | 'paused_reason'
    | 'plan_id'
    | 'seats_limit'
    | 'legal_name'
    | 'trade_name'
    | 'cnpj'
    | 'email'
    | 'phone'
    | 'website'
    | 'address'
    | 'firstAdminName'
    | 'firstAdminEmail'
    | 'welcome_email_auto'
    | 'tools_enabled'
    | 'capacity_limits'
    | 'storage_gb_limit'
  >
>;
