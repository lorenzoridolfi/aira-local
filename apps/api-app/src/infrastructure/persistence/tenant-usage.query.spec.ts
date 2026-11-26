import { describe, expect, it } from 'vitest';

import type {
  TenantUsageQuery,
  TenantUsageRowProps,
} from '../../domain/tenant-usage';
import { applyUsageQuery } from './tenant-usage.query';

function makeRow(
  overrides: Partial<TenantUsageRowProps> = {},
): TenantUsageRowProps {
  return {
    tenant_id: overrides.tenant_id ?? 't-default',
    tenant_name: 'Tenant',
    tenant_slug: 'tenant',
    status: 'ativo',
    plan_id: 'plan-1',
    members_used: 1,
    seats_limit: 10,
    workspaces_used: 1,
    ai_tokens_limit: 1000,
    storage_limit_gb: 10,
    created_at: '2026-01-01T00:00:00.000Z',
    paused_reason: undefined,
    ai_cost_brl: 0,
    mrr_brl: 0,
    margin_brl: 0,
    workspaces_limit: 5,
    personas_this_month: 0,
    interviews_this_month: 0,
    ai_tokens_consumed: 0,
    ai_tokens_breakdown: {
      chat: 0,
      personas_sinteticas: 0,
      pesquisa_quali: 0,
      aira_insights: 0,
      radar_trends: 0,
      ai_squad: 0,
    },
    storage_used_gb: 0,
    last_activity_at: '2026-01-01T00:00:00.000Z',
    next_renewal_at: '2026-02-01T00:00:00.000Z',
    health_score: 50,
    payment_status: 'ok',
    pending_invites: 0,
    active_jobs: 0,
    ...overrides,
  };
}

function makeQuery(overrides: Partial<TenantUsageQuery> = {}): TenantUsageQuery {
  return {
    page: 1,
    limit: 10,
    dir: 'desc',
    onlyIssues: false,
    ...overrides,
  };
}

describe('applyUsageQuery', () => {
  describe('onlyIssues', () => {
    it('inclui inadimplência (pausado + paused_reason=inadimplencia)', () => {
      const issue = makeRow({
        tenant_id: 'inadimplente',
        status: 'pausado',
        paused_reason: 'inadimplencia',
      });
      const healthy = makeRow({ tenant_id: 'sadio' });
      const result = applyUsageQuery(
        [issue, healthy],
        makeQuery({ onlyIssues: true }),
      );
      expect(result.data.map((r) => r.tenant_id)).toEqual(['inadimplente']);
      expect(result.total).toBe(1);
    });

    it('inclui margem negativa fora de trial', () => {
      const issue = makeRow({
        tenant_id: 'neg-margin',
        status: 'ativo',
        margin_brl: -10,
      });
      const healthy = makeRow({ tenant_id: 'sadio', margin_brl: 5 });
      const result = applyUsageQuery(
        [issue, healthy],
        makeQuery({ onlyIssues: true }),
      );
      expect(result.data.map((r) => r.tenant_id)).toEqual(['neg-margin']);
    });

    it('inclui pagamento ruim (overdue ou card_declined)', () => {
      const overdue = makeRow({
        tenant_id: 'overdue',
        payment_status: 'overdue',
      });
      const declined = makeRow({
        tenant_id: 'declined',
        payment_status: 'card_declined',
      });
      const healthy = makeRow({ tenant_id: 'sadio' });
      const result = applyUsageQuery(
        [overdue, declined, healthy],
        makeQuery({ onlyIssues: true }),
      );
      expect(result.data.map((r) => r.tenant_id).sort()).toEqual([
        'declined',
        'overdue',
      ]);
    });

    it('exclui linhas sadias', () => {
      const healthy = makeRow({
        tenant_id: 'sadio',
        status: 'ativo',
        margin_brl: 100,
        payment_status: 'ok',
      });
      const result = applyUsageQuery(
        [healthy],
        makeQuery({ onlyIssues: true }),
      );
      expect(result.data).toEqual([]);
      expect(result.total).toBe(0);
    });

    it('trial com margem negativa NÃO entra por margem', () => {
      const trial = makeRow({
        tenant_id: 'trial-neg',
        status: 'trial',
        margin_brl: -50,
        payment_status: 'trial',
      });
      const result = applyUsageQuery([trial], makeQuery({ onlyIssues: true }));
      expect(result.data).toEqual([]);
      expect(result.total).toBe(0);
    });

    it('não aplica filtro de issues quando onlyIssues=false', () => {
      const healthy = makeRow({ tenant_id: 'sadio' });
      const result = applyUsageQuery([healthy], makeQuery({ onlyIssues: false }));
      expect(result.total).toBe(1);
    });
  });

  describe('ordenação por chave', () => {
    it('ordena por ai_cost_brl asc', () => {
      const rows = [
        makeRow({ tenant_id: 'b', ai_cost_brl: 30 }),
        makeRow({ tenant_id: 'a', ai_cost_brl: 10 }),
        makeRow({ tenant_id: 'c', ai_cost_brl: 20 }),
      ];
      const result = applyUsageQuery(
        rows,
        makeQuery({ sort: 'ai_cost_brl', dir: 'asc' }),
      );
      expect(result.data.map((r) => r.tenant_id)).toEqual(['a', 'c', 'b']);
    });

    it('ordena por ai_cost_brl desc', () => {
      const rows = [
        makeRow({ tenant_id: 'b', ai_cost_brl: 30 }),
        makeRow({ tenant_id: 'a', ai_cost_brl: 10 }),
        makeRow({ tenant_id: 'c', ai_cost_brl: 20 }),
      ];
      const result = applyUsageQuery(
        rows,
        makeQuery({ sort: 'ai_cost_brl', dir: 'desc' }),
      );
      expect(result.data.map((r) => r.tenant_id)).toEqual(['b', 'c', 'a']);
    });

    it('ordena por health_score asc', () => {
      const rows = [
        makeRow({ tenant_id: 'high', health_score: 90 }),
        makeRow({ tenant_id: 'low', health_score: 10 }),
        makeRow({ tenant_id: 'mid', health_score: 50 }),
      ];
      const result = applyUsageQuery(
        rows,
        makeQuery({ sort: 'health_score', dir: 'asc' }),
      );
      expect(result.data.map((r) => r.tenant_id)).toEqual([
        'low',
        'mid',
        'high',
      ]);
    });

    it('ordena por margin_brl desc', () => {
      const rows = [
        makeRow({ tenant_id: 'neg', margin_brl: -5 }),
        makeRow({ tenant_id: 'pos', margin_brl: 100 }),
        makeRow({ tenant_id: 'zero', margin_brl: 0 }),
      ];
      const result = applyUsageQuery(
        rows,
        makeQuery({ sort: 'margin_brl', dir: 'desc' }),
      );
      expect(result.data.map((r) => r.tenant_id)).toEqual([
        'pos',
        'zero',
        'neg',
      ]);
    });

    it('é estável usando índice como tie-break', () => {
      const rows = [
        makeRow({ tenant_id: 'first', ai_cost_brl: 5 }),
        makeRow({ tenant_id: 'second', ai_cost_brl: 5 }),
        makeRow({ tenant_id: 'third', ai_cost_brl: 5 }),
      ];
      const result = applyUsageQuery(
        rows,
        makeQuery({ sort: 'ai_cost_brl', dir: 'asc' }),
      );
      expect(result.data.map((r) => r.tenant_id)).toEqual([
        'first',
        'second',
        'third',
      ]);
    });
  });

  describe('ordenação default (created_at desc)', () => {
    it('ordena por created_at desc quando sort indefinido', () => {
      const rows = [
        makeRow({ tenant_id: 'old', created_at: '2026-01-01T00:00:00.000Z' }),
        makeRow({ tenant_id: 'new', created_at: '2026-03-01T00:00:00.000Z' }),
        makeRow({ tenant_id: 'mid', created_at: '2026-02-01T00:00:00.000Z' }),
      ];
      const result = applyUsageQuery(rows, makeQuery({ sort: undefined }));
      expect(result.data.map((r) => r.tenant_id)).toEqual([
        'new',
        'mid',
        'old',
      ]);
    });
  });

  describe('paginação', () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      makeRow({ tenant_id: `t-${i}`, ai_cost_brl: i }),
    );
    const baseQuery = makeQuery({ sort: 'ai_cost_brl', dir: 'asc' });

    it('página cheia (limit 10)', () => {
      const result = applyUsageQuery(rows, { ...baseQuery, page: 1, limit: 10 });
      expect(result.data).toHaveLength(10);
      expect(result.total).toBe(25);
      const ids = result.data.map((r) => r.tenant_id);
      expect(ids[0]).toBe('t-0');
      expect(ids[9]).toBe('t-9');
    });

    it('última página parcial', () => {
      const result = applyUsageQuery(rows, { ...baseQuery, page: 3, limit: 10 });
      expect(result.data).toHaveLength(5);
      expect(result.total).toBe(25);
      const ids = result.data.map((r) => r.tenant_id);
      expect(ids[0]).toBe('t-20');
      expect(ids[4]).toBe('t-24');
    });

    it('página fora do range → data vazio com total correto', () => {
      const result = applyUsageQuery(rows, { ...baseQuery, page: 99, limit: 10 });
      expect(result.data).toEqual([]);
      expect(result.total).toBe(25);
    });
  });

  describe('total reflete pós-onlyIssues, não o slice', () => {
    it('conta apenas linhas com problema antes do slice', () => {
      const issues = Array.from({ length: 12 }, (_, i) =>
        makeRow({ tenant_id: `issue-${i}`, payment_status: 'overdue' }),
      );
      const healthy = Array.from({ length: 5 }, (_, i) =>
        makeRow({ tenant_id: `ok-${i}` }),
      );
      const result = applyUsageQuery(
        [...issues, ...healthy],
        makeQuery({ onlyIssues: true, page: 1, limit: 10 }),
      );
      expect(result.data).toHaveLength(10);
      expect(result.total).toBe(12);
    });
  });

  describe('imutabilidade', () => {
    it('não muta o array de entrada', () => {
      const rows = [
        makeRow({ tenant_id: 'b', ai_cost_brl: 30 }),
        makeRow({ tenant_id: 'a', ai_cost_brl: 10 }),
      ];
      const snapshot = rows.map((r) => r.tenant_id);
      applyUsageQuery(rows, makeQuery({ sort: 'ai_cost_brl', dir: 'asc' }));
      expect(rows.map((r) => r.tenant_id)).toEqual(snapshot);
    });
  });
});
