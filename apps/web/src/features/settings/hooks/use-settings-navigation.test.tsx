import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

// Fixa a visibilidade de tabs por role no menu superior de Settings — em
// especial o recorte do mjv-member (MJV_MEMBER_TABS). Rede pra troca da
// estrutura da lista (array → Set).

const authState = {
  appRole: 'customer-admin' as string,
  isMjvAdmin: false,
  isMjvMember: false,
};

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ user: { appRole: authState.appRole } }),
  useIsMjvAdmin: () => authState.isMjvAdmin,
  useIsMjvMember: () => authState.isMjvMember,
}));

const { useSettingsNavigation } = await import('./use-settings-navigation');

const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={['/settings']}>{children}</MemoryRouter>
);

function tabsFor(role: string, flags: { isMjvAdmin?: boolean; isMjvMember?: boolean } = {}) {
  authState.appRole = role;
  authState.isMjvAdmin = flags.isMjvAdmin ?? false;
  authState.isMjvMember = flags.isMjvMember ?? false;
  const { result } = renderHook(() => useSettingsNavigation(), { wrapper });
  return result.current.visibleTabs.map((t) => t.id);
}

beforeEach(() => {
  authState.appRole = 'customer-admin';
  authState.isMjvAdmin = false;
  authState.isMjvMember = false;
});

describe('useSettingsNavigation · visibleTabs por role', () => {
  // Spec `settings-somente-mjv-admin` (SET-06a): Perfil + Visão geral — as
  // duas URLs que o `RequireSettingsAccess` libera para ele. Antes era só Perfil.
  it('mjv-member vê Perfil e Visão geral no menu superior', () => {
    expect(tabsFor('mjv-member', { isMjvMember: true })).toEqual(['profile', 'overview']);
  });

  it('customer-admin vê mais que Perfil', () => {
    const tabs = tabsFor('customer-admin');
    expect(tabs).toContain('profile');
    expect(tabs.length).toBeGreaterThan(1);
  });

  it('customer-member (não admin) não vê as tabs adminOnly', () => {
    const tabs = tabsFor('customer-member');
    expect(tabs).toContain('profile');
    expect(tabs).not.toContain('members');
  });

  // Sem 'overview' aqui, `activeTab` cai no default e o effect de normalização
  // redireciona `?tab=overview` para /settings/dashboard: a tela fica
  // inalcançável para o mjv-admin. O teste guarda a entrada, não a ordem.
  it('mjv-admin vê Visão geral no menu superior', () => {
    expect(tabsFor('mjv-admin', { isMjvAdmin: true })).toContain('overview');
  });

  // E nada além das duas: qualquer outra tab no aside seria um link que desloga.
  it('mjv-member não vê tabs do mjv-admin', () => {
    const tabs = tabsFor('mjv-member', { isMjvMember: true });
    for (const t of ['dashboard', 'usage', 'plans-services', 'invite-template', 'members']) {
      expect(tabs).not.toContain(t);
    }
  });
});

describe('useSettingsNavigation · activeTab', () => {
  function activeTabFor(
    role: string,
    tab: string,
    flags: { isMjvAdmin?: boolean; isMjvMember?: boolean } = {},
  ) {
    authState.appRole = role;
    authState.isMjvAdmin = flags.isMjvAdmin ?? false;
    authState.isMjvMember = flags.isMjvMember ?? false;
    const { result } = renderHook(() => useSettingsNavigation(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[`/settings?tab=${tab}`]}>{children}</MemoryRouter>
      ),
    });
    return result.current.activeTab;
  }

  it('mjv-admin em ?tab=overview fica em overview, e não cai no dashboard', () => {
    expect(activeTabFor('mjv-admin', 'overview', { isMjvAdmin: true })).toBe('overview');
  });

  it('customer-admin em ?tab=overview segue em overview', () => {
    expect(activeTabFor('customer-admin', 'overview')).toBe('overview');
  });

  // Sem 'overview' em MJV_MEMBER_TABS o activeTab cairia no default ('profile')
  // e a normalização reescreveria a URL — a Visão geral dele seria inalcançável.
  it('mjv-member em ?tab=overview fica em overview', () => {
    expect(activeTabFor('mjv-member', 'overview', { isMjvMember: true })).toBe('overview');
  });
});
