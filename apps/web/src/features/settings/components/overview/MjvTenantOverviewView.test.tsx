import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { CustomerOverviewData } from '@/features/admin/types/customer-overview';
import type { Tenant } from '@/features/tenants/types';

// O recorte do plano em si já é testado em `FeatureToggleMatrix.test.tsx`. O que
// esta tela pode quebrar é a LIGAÇÃO: pegar o cliente do combo (e não o da URL
// nem o do token) e descer o plano DELE até a lista. Por isso o
// `ClienteMembersDrillIn` vira sonda e o teste afirma sobre as props.

const tenantState = vi.hoisted(() => ({ currentTenantId: null as string | null }));
const tenantsState = vi.hoisted(() => ({ tenants: [] as unknown[] }));
const overviewState = vi.hoisted(() => ({ data: undefined as unknown }));
const drillInProps = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));

vi.mock('@/providers/TenantProvider', () => ({
  useTenant: () => ({ currentTenantId: tenantState.currentTenantId }),
}));
vi.mock('@/features/tenants/hooks/use-tenants', () => ({
  useTenants: () => ({ tenants: tenantsState.tenants, update: vi.fn() }),
}));
vi.mock('@/providers/TenantsProvider', () => ({
  useTenantsContext: () => ({ customerMutationCount: 0 }),
}));

const useCustomerOverviewMock = vi.hoisted(() => vi.fn());
vi.mock('@/features/admin/hooks/use-customer-overview', () => ({
  useCustomerOverview: useCustomerOverviewMock,
}));

vi.mock('../ClienteMembersDrillIn', () => ({
  ClienteMembersDrillIn: (props: Record<string, unknown>) => {
    drillInProps.current = props;
    return <div data-testid="cliente-members" />;
  },
}));

const { MjvTenantOverviewView } = await import('./MjvTenantOverviewView');

const ACME = { id: 'ten-1', name: 'Acme' } as unknown as Tenant;
// Vem ANTES da Acme na lista de propósito: sem isso, `tenants[0]` passaria por
// "o cliente selecionado" em todo teste deste arquivo.
const OUTRO = { id: 'ten-0', name: 'Outro Cliente' } as unknown as Tenant;
const LISTA = [OUTRO, ACME];

function overview(over: Partial<CustomerOverviewData> = {}): CustomerOverviewData {
  return {
    plan: {
      id: 'pl-1',
      name: 'Padrão',
      seats: 10,
      tokens: 100,
      storageGb: 500,
      monthlyPrice: null,
      yearlyPrice: null,
    },
    members: [
      {
        id: 'm1',
        name: 'Joana Ribeiro',
        email: 'joana@acme.com',
        role: 'customer-admin',
        status: 'active',
        lastAccessAt: null,
        source: 'customer',
        featureFlags: [{ name: 'ai_squad', enable: false }],
      },
    ],
    ...over,
  } as CustomerOverviewData;
}

beforeEach(() => {
  tenantState.currentTenantId = null;
  tenantsState.tenants = [];
  overviewState.data = undefined;
  drillInProps.current = null;
  useCustomerOverviewMock.mockReset();
  useCustomerOverviewMock.mockImplementation(() => ({
    useData: () => ({ data: overviewState.data }),
  }));
});

describe('MjvTenantOverviewView', () => {
  it('sem cliente selecionado, explica onde escolher em vez de listar vazio', () => {
    render(<MjvTenantOverviewView />);

    expect(screen.getByText('Nenhum cliente selecionado')).toBeInTheDocument();
    expect(screen.queryByTestId('cliente-members')).not.toBeInTheDocument();
  });

  it('sem cliente selecionado, não busca overview de ninguém', () => {
    render(<MjvTenantOverviewView />);

    expect(useCustomerOverviewMock).toHaveBeenCalledWith(undefined, 0);
  });

  it('busca o overview do cliente do COMBO', () => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = LISTA;

    render(<MjvTenantOverviewView />);

    expect(useCustomerOverviewMock).toHaveBeenCalledWith('ten-1', 0);
  });

  // A lista de clientes do mjv-admin tem todos os tenants; o escolhido não é
  // "o primeiro". Pegá-lo por posição mostraria os usuários do cliente errado
  // — com as permissões do plano errado — sem erro nenhum na tela.
  it('monta a lista do cliente ESCOLHIDO, não do primeiro da lista', () => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = LISTA;
    overviewState.data = overview();

    render(<MjvTenantOverviewView />);

    expect(drillInProps.current?.tenant).toBe(ACME);
  });

  it('cliente escolhido cuja linha ainda não chegou mostra carga, não o estado vazio', () => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = [];

    render(<MjvTenantOverviewView />);

    expect(screen.getByLabelText('Carregando usuários')).toBeInTheDocument();
    expect(screen.queryByText('Nenhum cliente selecionado')).not.toBeInTheDocument();
  });

  // O plano não tem ferramentas (spec `ferramentas-so-no-tenant`): nada de
  // ferramenta do plano desce para a matriz.
  it('não desce tools do plano para o drill-in', () => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = LISTA;
    overviewState.data = overview();

    render(<MjvTenantOverviewView />);

    expect(Object.keys(drillInProps.current!).filter((k) => k.startsWith('plan'))).toEqual([]);
  });

  it('enquanto o overview não chegou, overrideMembers é undefined', () => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = LISTA;

    render(<MjvTenantOverviewView />);

    expect(drillInProps.current?.overrideMembers).toBeUndefined();
  });

  it('a lista exibida vem do overview, que é quem traz as flags por membro', () => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = LISTA;
    overviewState.data = overview();

    render(<MjvTenantOverviewView />);

    expect(drillInProps.current?.overrideMembers).toEqual([
      expect.objectContaining({
        id: 'm1',
        full_name: 'Joana Ribeiro',
        feature_flags: [{ name: 'ai_squad', enable: false }],
      }),
    ]);
  });

  it('não repete Cobrança/Consumo/Auditoria, que são do drill-in', () => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = LISTA;
    overviewState.data = overview();

    render(<MjvTenantOverviewView />);

    expect(drillInProps.current?.showOperations).toBe(false);
  });

  // SET-06a: o mjv-member usa esta mesma tela, com as permissões que tinha no
  // drill-in (somente leitura). Sem a prop, o default é o do mjv-admin.
  it.each([
    [undefined, 'commercial'],
    ['mjv-member', 'mjv-member'],
  ] as const)('variant %s chega à lista como %s', (variant, esperado) => {
    tenantState.currentTenantId = 'ten-1';
    tenantsState.tenants = LISTA;
    overviewState.data = overview();

    render(<MjvTenantOverviewView variant={variant} />);

    expect(drillInProps.current?.variant).toBe(esperado);
  });
});
