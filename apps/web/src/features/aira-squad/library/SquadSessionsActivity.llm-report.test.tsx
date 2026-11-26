import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { SquadSessionSummary } from '../lib/squad-engine';

/**
 * Exportar o relatório de uso da LLM pelo card (spec `api-ai-squad-v4-exportar-relatorio-llm`,
 * EX-07..EX-10): só `mjv-admin` vê o item; o clique chama o serviço com id, token e cliente e
 * baixa o `.md` com o nome que o serviço devolveu; falha vira toast (404 com o `detail`).
 */
const h = vi.hoisted(() => ({
  isMjvAdmin: true,
  getReport: vi.fn(),
  problemDetail: vi.fn((): string | null => null),
  baixarTexto: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'tok' }),
  useIsMjvAdmin: () => h.isMjvAdmin,
}));
vi.mock('@/providers/TenantProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/providers/TenantProvider')>();
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: 'tenant-de-teste' }),
    useTenantScope: () => ({
      deferred: false,
      customerHeaders: { 'x-customer-id': 'tenant-de-teste' },
      scopeKey: 'tenant-de-teste',
    }),
  };
});
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../lib/download', () => ({ baixarTexto: h.baixarTexto }));
vi.mock('../lib/squad-engine', () => ({
  listSquadSessions: async () => [SESSAO],
  deleteSquadSession: vi.fn(),
  renameSquadSession: vi.fn(),
  getSessionLog: vi.fn(),
  getSessionLlmReport: (...a: unknown[]) => h.getReport(...a),
  problemDetail: (...a: unknown[]) => h.problemDetail(...(a as [])),
}));

// O Radix não abre menu por clique sintético em jsdom; o pass-through mantém os
// itens no DOM para que "ausente" signifique ausente, e não "menu fechado".
vi.mock('@aira/ui/components/dropdown-menu', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: ({
      children,
      onClick,
    }: {
      children?: React.ReactNode;
      onClick?: (e: React.MouseEvent) => void;
    }) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
    DropdownMenuTrigger: Pass,
  };
});

const SESSAO: SquadSessionSummary = {
  id: 's1',
  squad: 'innovation-crew-v3',
  recipe: 'innovation-crew-v3',
  challenge: 'Reduzir filas no caixa',
  status: 'done',
  created: new Date().toISOString(),
} as SquadSessionSummary;

const ITEM = 'Exportar relatório de LLM';

async function montar() {
  const { SquadSessionsActivity } = await import('./SquadSessionsActivity');
  render(
    <MemoryRouter>
      <SquadSessionsActivity />
    </MemoryRouter>,
  );
  await screen.findByText('Reduzir filas no caixa');
}

beforeEach(() => {
  vi.clearAllMocks();
  h.isMjvAdmin = true;
  h.problemDetail.mockReturnValue(null);
  h.getReport.mockResolvedValue({ filename: 'relatorio-llm-2026-10-16-s1abcdef.md', markdown: '# r' });
});

describe('SquadSessionsActivity — exportar relatório de LLM', () => {
  it('⭐ quem não é mjv-admin não vê o item', async () => {
    h.isMjvAdmin = false;
    await montar();
    expect(screen.queryByText(ITEM)).not.toBeInTheDocument();
  });

  it('mjv-admin: chama o serviço com id, token e cliente e baixa com o nome devolvido', async () => {
    await montar();
    await userEvent.setup().click(screen.getByText(ITEM));

    await waitFor(() =>
      expect(h.baixarTexto).toHaveBeenCalledWith(
        'relatorio-llm-2026-10-16-s1abcdef.md',
        '# r',
        'text/markdown',
      ),
    );
    expect(h.getReport).toHaveBeenCalledWith('s1', 'tok', 'tenant-de-teste');
  });

  it('clique repetido com o download em voo não dispara outra chamada', async () => {
    let liberar: (v: { filename: string; markdown: string }) => void = () => {};
    h.getReport.mockImplementationOnce(() => new Promise((r) => (liberar = r)));
    await montar();
    const user = userEvent.setup();

    await user.click(screen.getByText(ITEM));
    await user.click(screen.getByText(ITEM));
    expect(h.getReport).toHaveBeenCalledTimes(1);

    liberar({ filename: 'a.md', markdown: '#' });
    await waitFor(() => expect(h.baixarTexto).toHaveBeenCalledTimes(1));
    // Terminou: o item volta a funcionar.
    await user.click(screen.getByText(ITEM));
    await waitFor(() => expect(h.getReport).toHaveBeenCalledTimes(2));
  });

  it('falha genérica vira toast padrão, sem baixar nada', async () => {
    h.getReport.mockRejectedValueOnce(new Error('500'));
    await montar();
    const { toast } = await import('sonner');

    await userEvent.setup().click(screen.getByText(ITEM));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Não foi possível exportar o relatório. Tente novamente.',
      ),
    );
    expect(h.baixarTexto).not.toHaveBeenCalled();
  });

  it('404 com detalhe: o toast mostra o motivo do backend', async () => {
    const erro = new Error('404');
    h.getReport.mockRejectedValueOnce(erro);
    h.problemDetail.mockReturnValueOnce(
      'Relatório indisponível: esta sessão não tem chamadas registradas.',
    );
    await montar();
    const { toast } = await import('sonner');

    await userEvent.setup().click(screen.getByText(ITEM));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Relatório indisponível: esta sessão não tem chamadas registradas.',
      ),
    );
    expect(h.problemDetail).toHaveBeenCalledWith(erro, 404);
  });
});
