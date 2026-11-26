import { buildMockUsageFields, MockUsageSeed } from './tenant-usage.mock';

const BASE_DATE = new Date('2025-01-15T00:00:00.000Z');

function seed(overrides: Partial<MockUsageSeed> = {}): MockUsageSeed {
  return {
    tenantId: 'tenant-abc-123',
    status: 'ativo',
    planTokens: 5_000_000,
    planStorageGb: 100,
    createdAt: BASE_DATE,
    ...overrides,
  };
}

describe('buildMockUsageFields', () => {
  it('é determinístico: mesmo seed retorna objetos deep-equal', () => {
    const a = buildMockUsageFields(seed());
    const b = buildMockUsageFields(seed());

    expect(a).toEqual(b);
  });

  it('seeds diferentes (tenantId distinto) divergem em pelo menos um campo', () => {
    const a = buildMockUsageFields(seed({ tenantId: 'tenant-aaa' }));
    const b = buildMockUsageFields(seed({ tenantId: 'tenant-bbb' }));

    expect(a).not.toEqual(b);
  });

  it('margin_brl === mrr_brl - ai_cost_brl', () => {
    const r = buildMockUsageFields(seed());

    expect(r.margin_brl).toBe(r.mrr_brl - r.ai_cost_brl);
  });

  it('planTokens > 0 → ai_tokens_consumed <= planTokens', () => {
    const planTokens = 5_000_000;
    const r = buildMockUsageFields(seed({ planTokens }));

    expect(r.ai_tokens_consumed).toBeLessThanOrEqual(planTokens);
  });

  it('soma das 5 chaves de ai_tokens_breakdown === ai_tokens_consumed', () => {
    const r = buildMockUsageFields(seed());
    const { chat, personas_sinteticas, pesquisa_quali, aira_insights, radar_trends } =
      r.ai_tokens_breakdown;
    const sum = chat + personas_sinteticas + pesquisa_quali + aira_insights + radar_trends;

    expect(sum).toBe(r.ai_tokens_consumed);
  });

  it('breakdown soma exata também quando planTokens === 0 (valor base)', () => {
    const r = buildMockUsageFields(seed({ planTokens: 0 }));
    const { chat, personas_sinteticas, pesquisa_quali, aira_insights, radar_trends } =
      r.ai_tokens_breakdown;
    const sum = chat + personas_sinteticas + pesquisa_quali + aira_insights + radar_trends;

    expect(sum).toBe(r.ai_tokens_consumed);
    expect(r.ai_tokens_consumed).toBeGreaterThan(0);
  });

  it('planStorageGb > 0 → storage_used_gb <= planStorageGb', () => {
    const planStorageGb = 100;
    const r = buildMockUsageFields(seed({ planStorageGb }));

    expect(r.storage_used_gb).toBeLessThanOrEqual(planStorageGb);
  });

  it('status trial → mrr_brl === 0 e payment_status === "trial"', () => {
    const r = buildMockUsageFields(seed({ status: 'trial' }));

    expect(r.mrr_brl).toBe(0);
    expect(r.payment_status).toBe('trial');
  });

  it('status pausado → paused_reason inadimplencia, payment overdue, next_renewal null', () => {
    const r = buildMockUsageFields(seed({ status: 'pausado' }));

    expect(r.paused_reason).toBe('inadimplencia');
    expect(r.payment_status).toBe('overdue');
    expect(r.next_renewal_at).toBeNull();
  });

  it('status ativo → paused_reason undefined e next_renewal_at é ISO válido', () => {
    const r = buildMockUsageFields(seed({ status: 'ativo' }));

    expect(r.paused_reason).toBeUndefined();
    expect(r.next_renewal_at).not.toBeNull();
    expect(new Date(r.next_renewal_at as string).toISOString()).toBe(r.next_renewal_at);
  });

  it('health_score respeita a faixa por status', () => {
    const ativo = buildMockUsageFields(seed({ status: 'ativo' }));
    const trial = buildMockUsageFields(seed({ status: 'trial' }));
    const pausado = buildMockUsageFields(seed({ status: 'pausado' }));

    expect(ativo.health_score).toBeGreaterThanOrEqual(78);
    expect(ativo.health_score).toBeLessThanOrEqual(99);
    expect(trial.health_score).toBeGreaterThanOrEqual(50);
    expect(trial.health_score).toBeLessThanOrEqual(75);
    expect(pausado.health_score).toBeGreaterThanOrEqual(20);
    expect(pausado.health_score).toBeLessThanOrEqual(40);
  });
});
