import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Tenant } from '../types';
import { TenantToolsPanel } from './TenantToolsPanel';

function makeTenant(overrides: Partial<Tenant> = {}): Tenant {
  return {
    id: 'tenant-1',
    name: 'Cliente Um',
    slug: 'cliente-um',
    status: 'ativo',
    member_count: 3,
    workspace_count: 1,
    seats_limit: 10,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Tenant;
}

describe('TenantToolsPanel', () => {
  it('persiste o patch completo de tools_enabled ao desligar uma tool', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);

    render(
      <TenantToolsPanel
        tenant={makeTenant({
          tools_enabled: {
            personas_sinteticas: true,
            workspaces: false,
            ai_squad: false,
          },
        })}
       
        onUpdate={onUpdate}
      />,
    );

    await user.click(screen.getByRole('switch', { name: /personas/i }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({
      tools_enabled: {
        personas_sinteticas: false,
        workspaces: false,
        ai_squad: false,
      },
    });
  });

  it('usa o default (tudo ligado) quando o tenant não tem tools_enabled', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);

    render(<TenantToolsPanel tenant={makeTenant()} onUpdate={onUpdate} />);

    await user.click(screen.getByRole('switch', { name: /^personas$/i }));

    expect(onUpdate).toHaveBeenCalledWith({
      tools_enabled: {
        personas_sinteticas: false,
        workspaces: true,
        ai_squad: true,
      },
    });
  });

  // As três tools são revogáveis, nenhuma é "em breve", e a Pesquisa Quali
  // tem o próprio toggle, como recurso de Personas.
  it('oferece toggle para as três tools e para a Pesquisa Quali', () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);

    render(<TenantToolsPanel tenant={makeTenant()} onUpdate={onUpdate} />);

    expect(screen.getByRole('switch', { name: /espaços/i })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /ai squads/i })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /pesquisa quali/i })).toBeChecked();
    expect(screen.getAllByRole('switch')).toHaveLength(4);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  // O recurso fica colado na tool que o contém, e não no fim da grade.
  it('a Pesquisa Quali vem logo depois de Personas', () => {
    render(<TenantToolsPanel tenant={makeTenant()} onUpdate={vi.fn()} />);

    const switches = screen.getAllByRole('switch');
    const personas = switches.indexOf(screen.getByRole('switch', { name: /^personas$/i }));
    const quali = switches.indexOf(screen.getByRole('switch', { name: /pesquisa quali/i }));
    expect(quali).toBe(personas + 1);
  });

  // A Quali é recurso, não tool: grava no `tools_enabled` do cliente junto das
  // três, e o backend não a cascateia para os membros.
  it('desligar a Pesquisa Quali grava pesquisa_quali false com as tools', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);

    render(<TenantToolsPanel tenant={makeTenant()} onUpdate={onUpdate} />);

    await user.click(screen.getByRole('switch', { name: /pesquisa quali/i }));

    expect(onUpdate).toHaveBeenCalledWith({
      tools_enabled: {
        personas_sinteticas: true,
        workspaces: true,
        ai_squad: true,
        pesquisa_quali: false,
      },
    });
  });

  // O mjv-admin altera a Quali mesmo com Personas desligada no cliente: o card
  // mostra e grava o valor do próprio recurso (caso real: Bradesco - MJV, 25/09).
  it('com Personas desligada, o mjv-admin ainda liga e desliga a Quali', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <TenantToolsPanel
        tenant={makeTenant({
          tools_enabled: { personas_sinteticas: false, workspaces: true, ai_squad: true },
        })}
       
        onUpdate={onUpdate}
      />,
    );

    const quali = screen.getByRole('switch', { name: /pesquisa quali/i });
    expect(quali).toBeEnabled();
    expect(quali).toBeChecked();

    await user.click(quali);

    expect(onUpdate).toHaveBeenCalledWith({
      tools_enabled: {
        personas_sinteticas: false,
        workspaces: true,
        ai_squad: true,
        pesquisa_quali: false,
      },
    });
  });

  // O `?? DEFAULT_TOOLS_ENABLED` antigo não disparava para um JSON gravado antes
  // de a tool existir: o objeto não é null, e a tool nova lia `undefined`.
  it('tool ausente do tools_enabled gravado vale ligada', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);

    render(
      <TenantToolsPanel
        tenant={makeTenant({
          tools_enabled: {
            personas_sinteticas: false,
          } as never,
        })}
       
        onUpdate={onUpdate}
      />,
    );

    expect(screen.getByRole('switch', { name: /espaços/i })).toBeChecked();
    expect(screen.getByRole('switch', { name: /ai squads/i })).toBeChecked();

    await user.click(screen.getByRole('switch', { name: /ai squads/i }));

    expect(onUpdate).toHaveBeenCalledWith({
      tools_enabled: {
        personas_sinteticas: false,
        workspaces: true,
        ai_squad: false,
      },
    });
  });

  // O provider (TenantsProvider.update) já exibe o toast de erro e RE-LANÇA.
  // O painel precisa consumir essa rejeição — senão vira unhandled rejection.
  it('anexa um handler de rejeição ao resultado de onUpdate e sobrevive à falha', async () => {
    const user = userEvent.setup();
    const probe = { rejectionHandled: false };
    // Thenable-sonda: registra se o chamador passou um onRejected.
    const failing = {
      then(_onFulfilled?: unknown, onRejected?: unknown) {
        if (typeof onRejected === 'function') {
          probe.rejectionHandled = true;
          onRejected(new Error('falha ao persistir'));
        }
        return undefined;
      },
    };
    const onUpdate = vi.fn(() => failing);

    render(<TenantToolsPanel tenant={makeTenant()} onUpdate={onUpdate} />);

    await user.click(screen.getByRole('switch', { name: /personas/i }));
    // Deixa a rejeição percorrer os microtasks antes de checar.
    await Promise.resolve();
    await Promise.resolve();

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(probe.rejectionHandled).toBe(true);
    expect(screen.getAllByRole('switch')).toHaveLength(4);
  });

  it('aceita onUpdate síncrono (sem Promise) sem quebrar', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn(() => undefined);

    render(<TenantToolsPanel tenant={makeTenant()} onUpdate={onUpdate} />);

    await user.click(screen.getByRole('switch', { name: /personas/i }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('switch')).toHaveLength(4);
  });

  // Spec `ferramentas-so-no-tenant` (D-2): o plano não tem ferramentas nem é
  // teto do tenant. O painel lista tudo e grava o que o admin escolheu.
  describe('sem teto do plano', () => {
    it('lista as três tools independentemente do plano', () => {
      render(
        <TenantToolsPanel
          tenant={makeTenant({
            tools_enabled: { personas_sinteticas: false, workspaces: false, ai_squad: false },
          })}
          onUpdate={vi.fn()}
        />,
      );

      expect(screen.getByRole('switch', { name: /^personas$/i })).not.toBeChecked();
      expect(screen.getByRole('switch', { name: /espaços/i })).not.toBeChecked();
      expect(screen.getByRole('switch', { name: /ai squads/i })).not.toBeChecked();
      // As três tools e a Quali, recurso de Personas.
      expect(screen.getAllByRole('switch')).toHaveLength(4);
      expect(screen.queryByText(/nenhuma tool incluída/i)).not.toBeInTheDocument();
    });

    it('desligar manda o valor sem cap', async () => {
      const user = userEvent.setup();
      const onUpdate = vi.fn().mockResolvedValue(undefined);

      render(
        <TenantToolsPanel
          tenant={makeTenant({
            tools_enabled: { personas_sinteticas: true, workspaces: true, ai_squad: true },
          })}
          onUpdate={onUpdate}
        />,
      );

      await user.click(screen.getByRole('switch', { name: /ai squads/i }));

      // As outras duas seguem `true`: nada é capado a `false` pelo caminho.
      expect(onUpdate).toHaveBeenCalledWith({
        tools_enabled: { personas_sinteticas: true, workspaces: true, ai_squad: false },
      });
    });

    it('ligar uma tool desligada manda true, sem teto', async () => {
      const user = userEvent.setup();
      const onUpdate = vi.fn().mockResolvedValue(undefined);

      render(
        <TenantToolsPanel
          tenant={makeTenant({
            tools_enabled: { personas_sinteticas: false, workspaces: false, ai_squad: false },
          })}
          onUpdate={onUpdate}
        />,
      );

      await user.click(screen.getByRole('switch', { name: /ai squads/i }));

      expect(onUpdate).toHaveBeenCalledWith({
        tools_enabled: { personas_sinteticas: false, workspaces: false, ai_squad: true },
      });
    });
  });
});
