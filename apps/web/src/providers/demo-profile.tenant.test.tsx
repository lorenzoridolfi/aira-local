import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { FEBRABAN_TENANT_SLUG, useIsFebrabanTenantSelected } from './demo-profile';

/**
 * O cliente selecionado (`TenantProvider`) e a lista do seletor
 * (`TenantsProvider`) são mockados: o que se prova aqui é o casamento id +
 * slug. O id muda entre ambientes; quem decide é o slug do cliente escolhido.
 */
const state = vi.hoisted(() => ({
  currentTenantId: null as string | null,
  tenants: [] as Array<{ id: string; slug: string }>,
}));

vi.mock('./TenantProvider', () => ({
  useTenant: () => ({ currentTenantId: state.currentTenantId }),
}));
vi.mock('./TenantsProvider', () => ({
  useTenantsContext: () => ({ tenants: state.tenants }),
}));
vi.mock('./AuthProvider', () => ({ useCanUseFeature: () => false }));

const FEBRABAN = { id: 'id-febraban', slug: FEBRABAN_TENANT_SLUG };
const ACME = { id: 'id-acme', slug: 'acme' };

beforeEach(() => {
  state.currentTenantId = null;
  state.tenants = [ACME, FEBRABAN];
});

describe('useIsFebrabanTenantSelected', () => {
  it('o slug é o do cliente Febraban', () => {
    expect(FEBRABAN_TENANT_SLUG).toBe('febraban2026');
  });

  it('com o Febraban selecionado → true', () => {
    state.currentTenantId = FEBRABAN.id;
    expect(renderHook(() => useIsFebrabanTenantSelected()).result.current).toBe(true);
  });

  it('com outro cliente selecionado → false', () => {
    state.currentTenantId = ACME.id;
    expect(renderHook(() => useIsFebrabanTenantSelected()).result.current).toBe(false);
  });

  it('sem cliente selecionado → false', () => {
    expect(renderHook(() => useIsFebrabanTenantSelected()).result.current).toBe(false);
  });

  it('id selecionado que não está na lista → false (lista ainda carregando)', () => {
    state.currentTenantId = FEBRABAN.id;
    state.tenants = [];
    expect(renderHook(() => useIsFebrabanTenantSelected()).result.current).toBe(false);
  });
});
