/**
 * ClientesCard — escolher o cliente NÃO tira a pessoa da rota em que ela está.
 *
 * O `navigate('/')` do `handleSelect` existia porque, antes, trocar de cliente
 * com uma rota aberta não recarregava nada — a tela ficava mostrando o cliente
 * anterior. Isso deixou de ser verdade: cada sítio de leitura tem o cliente na
 * chave do efeito (`useTenantScope`), então a rota se atualiza sozinha. O
 * redirecionamento virou perda de contexto e saiu.
 *
 * O atalho de "nenhum cliente cadastrado → Home" continua: ali não há o que
 * escolher, e abrir um dropdown vazio não ajudaria ninguém.
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';

import { ClientesCard } from './ClientesCard';

const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  setCurrentTenant: vi.fn(),
  tenants: [] as Array<{ id: string; name: string }>,
  currentTenantId: null as string | null,
  isMjvAdmin: false,
}));
// "Visão geral" é do mjv-admin (23/09): o papel entra por aqui.
vi.mock('@/providers/AuthProvider', () => ({ useIsMjvAdmin: () => h.isMjvAdmin }));

vi.mock('react-router', () => ({ useNavigate: () => h.navigate }));
vi.mock('@/features/tenants/hooks/use-tenants', () => ({
  useTenants: () => ({ tenants: h.tenants }),
}));
vi.mock('@/providers/TenantProvider', () => ({
  useTenant: () => ({
    currentTenantId: h.currentTenantId,
    setCurrentTenant: h.setCurrentTenant,
  }),
}));

// Dropdown e sidebar viram pass-through: o conteúdo do menu precisa estar no DOM
// sem depender de portal nem de estado de abertura do Radix.
vi.mock('@aira/ui/components/dropdown-menu', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  // `data-testid` no dublê: o CARD também é um `button` e o nome acessível dele
  // inclui o subtítulo com o cliente atual, então consultar por papel/texto
  // confundiria o gatilho com as opções do menu.
  const Item = ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) => (
    <button type="button" data-testid="opcao-cliente" onClick={onClick}>{children}</button>
  );
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: Item,
    DropdownMenuTrigger: Pass,
  };
});
vi.mock('@aira/ui/components/sidebar', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return { SidebarMenu: Pass, SidebarMenuItem: Pass, SidebarMenuButton: Pass };
});

beforeEach(() => {
  h.navigate.mockClear();
  h.setCurrentTenant.mockClear();
  h.tenants = [
    { id: 'cli-a', name: 'Cliente A' },
    { id: 'cli-b', name: 'Cliente B' },
  ];
  h.currentTenantId = null;
  h.isMjvAdmin = false;
});

describe('ClientesCard — seleção de cliente', () => {
  it('escolher um cliente grava o tenant e NÃO redireciona', () => {
    render(<ClientesCard collapsed={false} />);
    fireEvent.click(screen.getByText('Cliente A'));
    expect(h.setCurrentTenant).toHaveBeenCalledWith('cli-a');
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('trocar de cliente com outro já selecionado também não redireciona', () => {
    h.currentTenantId = 'cli-a';
    render(<ClientesCard collapsed={false} />);
    fireEvent.click(screen.getByText('Cliente B'));
    expect(h.setCurrentTenant).toHaveBeenCalledWith('cli-b');
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('no formato colapsado o comportamento é o mesmo', () => {
    render(<ClientesCard collapsed />);
    fireEvent.click(screen.getByText('Cliente A'));
    expect(h.setCurrentTenant).toHaveBeenCalledWith('cli-a');
    expect(h.navigate).not.toHaveBeenCalled();
  });

  /* O nome do cliente atual aparece como SUBTÍTULO do card; o que ele não pode
     fazer é aparecer também entre as opções de troca. Por isso a asserção é por
     um `data-testid` no item do menu, não por texto solto. */
  it('o cliente já selecionado não aparece entre as opções de troca', () => {
    h.currentTenantId = 'cli-a';
    render(<ClientesCard collapsed={false} />);
    const opcoes = screen.getAllByTestId('opcao-cliente').map((el) => el.textContent);
    expect(opcoes.join(' ')).not.toContain('Cliente A');
    expect(opcoes.join(' ')).toContain('Cliente B');
  });

  /* "Visão geral" volta ao estado sem cliente (23/09). É do mjv-admin, e só
     aparece quando há um cliente escolhido: sem cliente já se está nela. */
  it('o mjv-admin com cliente escolhido volta à Visão geral pelo primeiro item', () => {
    h.isMjvAdmin = true;
    h.currentTenantId = 'cli-a';
    render(<ClientesCard collapsed={false} />);
    fireEvent.click(screen.getByText('Visão geral'));
    expect(h.setCurrentTenant).toHaveBeenCalledWith(null);
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('sem cliente o card do mjv-admin diz Visão geral, e o menu não repete o item', () => {
    h.isMjvAdmin = true;
    render(<ClientesCard collapsed={false} />);
    expect(screen.getAllByText('Visão geral')).toHaveLength(1);
  });

  it('o mjv-member não tem Visão geral', () => {
    h.currentTenantId = 'cli-a';
    render(<ClientesCard collapsed={false} />);
    expect(screen.queryByText('Visão geral')).not.toBeInTheDocument();
  });
});
