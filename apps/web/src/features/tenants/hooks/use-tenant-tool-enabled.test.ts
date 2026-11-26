import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Tenant } from '../types';
import { useTenantToolEnabled } from './use-tenant-tool-enabled';

const ctrl = vi.hoisted(() => ({
  isMJV: false,
  currentTenantId: 't1' as string | null,
  tenants: [] as Partial<Tenant>[],
}));

vi.mock('@/providers/AuthProvider', () => ({ useIsMJV: () => ctrl.isMJV }));
vi.mock('@/providers/TenantProvider', () => ({
  useTenant: () => ({ currentTenantId: ctrl.currentTenantId }),
}));
vi.mock('./use-tenants', () => ({ useTenants: () => ({ tenants: ctrl.tenants }) }));

const TUDO = { personas_sinteticas: true, workspaces: true, ai_squad: true };

const ler = () => renderHook(() => useTenantToolEnabled('personas_sinteticas')).result.current;

beforeEach(() => {
  ctrl.isMJV = false;
  ctrl.currentTenantId = 't1';
  ctrl.tenants = [];
});

// Spec `ferramentas-so-no-tenant`: vale o `tools_enabled` do tenant (o plano
// não tem ferramentas). Ausente/NULL = ligada (D-7).
describe('useTenantToolEnabled', () => {
  it('tool desligada no tools_enabled do tenant → false', () => {
    ctrl.tenants = [{ id: 't1', tools_enabled: { ...TUDO, personas_sinteticas: false } }];
    expect(ler()).toBe(false);
  });

  it('tool ligada no tools_enabled do tenant → true', () => {
    ctrl.tenants = [{ id: 't1', tools_enabled: TUDO }];
    expect(ler()).toBe(true);
  });

  it('tools_enabled ausente → true (D-7)', () => {
    ctrl.tenants = [{ id: 't1' }];
    expect(ler()).toBe(true);
  });

  it('tenant fora da lista → true', () => {
    ctrl.tenants = [];
    expect(ler()).toBe(true);
  });

  it('mjv-* → true (as homes não são tenant-scoped para eles)', () => {
    ctrl.isMJV = true;
    ctrl.tenants = [{ id: 't1', tools_enabled: { ...TUDO, personas_sinteticas: false } }];
    expect(ler()).toBe(true);
  });
});
