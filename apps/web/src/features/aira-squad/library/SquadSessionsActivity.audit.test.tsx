import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { SquadSessionSummary } from '../lib/squad-engine';

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  // SPEC_DEVIATION: arquivo fora do "Where" da T13.
  // Reason: o componente passou a chamar `useTenantScope`, que por dentro usa o
  // `useTenant` REAL (não o dublê desta linha) e lança sem provider. Sem o dublê do
  // escopo, os testes já existentes deste arquivo ficariam vermelhos (MTFG-09).
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: "tenant-de-teste" }),
    useTenantScope: () => ({
      deferred: false,
      customerHeaders: { "x-customer-id": "tenant-de-teste" },
      scopeKey: "tenant-de-teste",
    }),
  };
});


/**
 * Export do log de auditoria (spec `biblioteca-ui-do-febraban`, R-09).
 *
 * ⚠️ O que este arquivo protege é o DEFAULT-OFF da env, não o desenho do menu.
 * A rota `/squad/sessions/{id}/logs.md` NÃO existe no api-ai-squad — o motor da
 * plataforma expõe sessions, stream, chat, approve e hitl, e nada mais. Ligar
 * `VITE_AUDIT_EXPORT` hoje troca "item ausente" por "404 na cara do usuário";
 * o único motivo de o item ser inofensivo é ele não aparecer por padrão.
 *
 * A env é lida no momento em que `@/lib/env` é avaliado, então cada caso
 * `stubEnv` → `resetModules` → `import()` dinâmico. Um `vi.mock('@/lib/env')`
 * não serviria: ele substituiria o módulo inteiro (API_BASE, USE_MOCKS…) e o
 * teste deixaria de exercitar a expressão que se quer travar.
 */
const h = vi.hoisted(() => ({
  getLog: vi.fn(async () => '# log'),
}));

vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ accessToken: 'tok' }), useIsMjvAdmin: () => false }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../lib/squad-engine', () => ({
  listSquadSessions: async () => [SESSAO],
  createSquadSession: vi.fn(),
  deleteSquadSession: vi.fn(),
  renameSquadSession: vi.fn(),
  getSessionLog: (...a: unknown[]) => h.getLog(...(a as [])),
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

/** Monta a lista com a env no valor pedido. `null` = variável ausente. */
async function montarCom(valorDaEnv: string | null) {
  if (valorDaEnv === null) vi.stubEnv('VITE_AUDIT_EXPORT', undefined as unknown as string);
  else vi.stubEnv('VITE_AUDIT_EXPORT', valorDaEnv);

  vi.resetModules();
  const { SquadSessionsActivity } = await import('./SquadSessionsActivity');
  render(
    <MemoryRouter>
      <SquadSessionsActivity />
    </MemoryRouter>,
  );
  // A lista carrega por efeito; sem isto o card ainda não existe.
  await screen.findByText('Reduzir filas no caixa');
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

describe('SquadSessionsActivity — export de log de auditoria', () => {
  it('⭐ env ausente: o item não aparece (default-off)', async () => {
    await montarCom(null);
    expect(screen.queryByText('Baixar auditoria')).not.toBeInTheDocument();
  });

  it('qualquer valor que não seja "1" também mantém o item fora', async () => {
    await montarCom('0');
    expect(screen.queryByText('Baixar auditoria')).not.toBeInTheDocument();
  });

  it('VITE_AUDIT_EXPORT=1: o item aparece e baixa o log com o token', async () => {
    await montarCom('1');
    const user = userEvent.setup();

    await user.click(screen.getByText('Baixar auditoria'));

    await waitFor(() => expect(h.getLog).toHaveBeenCalledWith('s1', 'tok'));
  });

  it('falha ao baixar vira toast, não exceção', async () => {
    h.getLog.mockRejectedValueOnce(new Error('404'));
    await montarCom('1');
    const user = userEvent.setup();
    const { toast } = await import('sonner');

    await user.click(screen.getByText('Baixar auditoria'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Não foi possível baixar o log desta sessão.'),
    );
  });
});
