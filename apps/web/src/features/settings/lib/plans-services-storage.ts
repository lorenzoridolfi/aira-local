// Storage compartilhado dos planos + configurações de cobrança.
// PlansServicesPanel edita esse estado; CreateTenantModal lê pra montar
// os cards de seleção de plano. Mesmo `STORAGE_KEY` em ambos os lados.

export type PlanId = 'p' | 'm' | 'g';

export interface Plan {
  id: PlanId;
  /** Customizável pelo admin. Default 'P' | 'M' | 'G'. */
  title: string;
  /** Pitch comercial curto do plano. Até 280 caracteres. Opcional. */
  description?: string;
  assentos: number;
  tokens: number;
  storage: number;
  /** Preço mensal em BRL. 0 = não cobrado. */
  monthlyPrice: number;
  /** Preço anual em BRL. 0 = não oferece anual. */
  yearlyPrice: number;
  /** Plano disponível pra novos tenants. Off = deprecated. */
  active: boolean;
}

/**
 * Configurações de cobrança globais — trial é dimensão do tenant, então
 * vive aqui (uma política única) e não por plano.
 */
export interface BillingSettings {
  /** Política de trial está ativa pra novos tenants. */
  trialEnabled: boolean;
  /** Duração do trial padrão pra novos tenants (em dias). 0 = sem trial. */
  trialDays: number;
  /** Plano vigente durante o trial. Após expirar, cai pro plano contratado. */
  trialPlanId: PlanId;
}

export interface StoredState {
  plans: Plan[];
  billing: BillingSettings;
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  trialEnabled: true,
  trialDays: 14,
  trialPlanId: 'p',
};

export const DEFAULT_TITLES: Record<PlanId, string> = { p: 'P', m: 'M', g: 'G' };

// O plano não tem ferramentas: elas moram no tenant (spec
// `ferramentas-so-no-tenant`, FT-06).
export const DEFAULT_PLANS: Plan[] = [
  { id: 'p', title: 'P', assentos: 1,   tokens: 10,  storage: 50,
    monthlyPrice: 49.9,  yearlyPrice: 499,  active: true },
  { id: 'm', title: 'M', assentos: 20,  tokens: 100, storage: 500,
    monthlyPrice: 149.9, yearlyPrice: 1499, active: true },
  { id: 'g', title: 'G', assentos: 100, tokens: 500, storage: 1500,
    monthlyPrice: 499.9, yearlyPrice: 4999, active: true },
];

export const PLANS_STORAGE_KEY = 'aira:plans-services';

export const DEFAULT_STATE: StoredState = {
  plans: DEFAULT_PLANS,
  billing: DEFAULT_BILLING_SETTINGS,
};

/* ── Leitores de campo ──
 * Um `pick*` por tipo: cada um decide sozinho se o valor salvo serve, e o
 * chamador vira uma lista plana de campos (sem ternário aninhado). */

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null) return null;
  return value as Record<string, unknown>;
}

function pickNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** String salva só vence o default se existir e não for vazia. */
function pickFilledString<T extends string | undefined>(value: unknown, fallback: T): string | T {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function isPlanId(value: unknown): value is PlanId {
  return value === 'p' || value === 'm' || value === 'g';
}

function hydratePlan(base: Plan, input: unknown): Plan {
  const stored = asRecord(input);
  if (!stored) return base;
  return {
    ...base,
    title: pickFilledString(stored.title, base.title),
    description: pickFilledString(stored.description, base.description),
    assentos: pickNumber(stored.assentos, base.assentos),
    tokens: pickNumber(stored.tokens, base.tokens),
    storage: pickNumber(stored.storage, base.storage),
    monthlyPrice: pickNumber(stored.monthlyPrice, base.monthlyPrice),
    yearlyPrice: pickNumber(stored.yearlyPrice, base.yearlyPrice),
    active: pickBoolean(stored.active, base.active),
  };
}

function hydratePlansArray(input: unknown): Plan[] {
  if (!Array.isArray(input) || input.length !== 3) return DEFAULT_PLANS;
  const storedPlans: unknown[] = input;
  // A saída sempre segue a ordem/identidade de DEFAULT_PLANS; o salvo só
  // preenche o que reconhece pelo `id`.
  return DEFAULT_PLANS.map((base) =>
    hydratePlan(base, storedPlans.find((item) => asRecord(item)?.id === base.id)),
  );
}

function hydrateBilling(input: unknown): BillingSettings {
  const stored = asRecord(input);
  if (!stored) return DEFAULT_BILLING_SETTINGS;
  return {
    trialEnabled: pickBoolean(stored.trialEnabled, DEFAULT_BILLING_SETTINGS.trialEnabled),
    trialDays: pickNumber(stored.trialDays, DEFAULT_BILLING_SETTINGS.trialDays),
    trialPlanId: isPlanId(stored.trialPlanId)
      ? stored.trialPlanId
      : DEFAULT_BILLING_SETTINGS.trialPlanId,
  };
}

/**
 * Lê o estado salvo. Aceita o shape novo `{ plans, billing }` e o shape
 * legacy (array de Plan) — fallback pro default em qualquer falha.
 */
export function loadPlansServicesFromStorage(): StoredState {
  if (typeof window === 'undefined') return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(PLANS_STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw);
    // Backwards compat: shape antigo era só o array de Plan.
    if (Array.isArray(parsed)) {
      return { plans: hydratePlansArray(parsed), billing: DEFAULT_BILLING_SETTINGS };
    }
    const stored = asRecord(parsed);
    if (stored) {
      return {
        plans: hydratePlansArray(stored.plans),
        billing: hydrateBilling(stored.billing),
      };
    }
    return DEFAULT_STATE;
  } catch {
    return DEFAULT_STATE;
  }
}
