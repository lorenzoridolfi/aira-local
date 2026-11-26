import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HomePersonasView } from './HomePersonasView';
import { ApiError } from '@/lib/api';
import type { PersonaGroup } from '../types';

const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  location: { state: null as unknown },
  grupos: [] as PersonaGroup[],
  gruposLoading: false,
  gruposError: null as string | null,
  personasEnabled: true,
  qualiEnabled: true,
  deferred: false,
  deletePersona: vi.fn(async () => {}),
  deletePersonaBulk: vi.fn(async () => {}),
  deleteGrupo: vi.fn(async () => {}),
  // Papel do usuário: os hooks de papel derivam dele, como no AuthProvider real.
  appRole: 'customer-member' as string,
  exportarRelatorioLlm: vi.fn(async () => ({ filename: 'r.md', conteudo: '# r' })),
  baixarTexto: vi.fn(),
  // Guarda os callbacks que a Home passa ao grid, para dirigi-los sem
  // depender da UI interna do grid (que tem teste próprio).
  gridProps: {} as Record<string, (arg: never) => unknown>,
}));

vi.mock('react-router', () => ({
  useNavigate: () => h.navigate,
  useLocation: () => h.location,
}));
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'tok', user: { appRole: h.appRole } }),
  useCanUseFeature: (key: string) => {
    if (key === 'pesquisa_quali') return h.qualiEnabled;
    if (key === 'personas_sinteticas') return h.personasEnabled;
    return true;
  },
  useIsMjvAdmin: () => h.appRole === 'mjv-admin',
  useIsMJV: () => h.appRole.startsWith('mjv-'),
}));
vi.mock('@/components/shared/arquivos/baixar', () => ({
  baixarTexto: (...a: unknown[]) => h.baixarTexto(...(a as [])),
}));
// Só `useTenantScope` é usado pela Home; o provider real exige contexto e
// lançaria "must be used within a TenantProvider" no render solto.
vi.mock('@/providers/TenantProvider', () => ({
  useTenantScope: () => ({
    deferred: h.deferred,
    customerHeaders: h.deferred ? undefined : { 'x-customer-id': 'c1' },
    scopeKey: h.deferred ? '' : 'c1',
  }),
}));
vi.mock('@/providers/PersonaGruposProvider', () => ({
  usePersonaGruposContext: () => ({
    grupos: h.grupos, loading: h.gruposLoading, error: h.gruposError,
  }),
}));
vi.mock('../services/personas-api', () => ({
  personasApi: {
    deletePersona: (...a: unknown[]) => h.deletePersona(...(a as [])),
    deletePersonaBulk: (...a: unknown[]) => h.deletePersonaBulk(...(a as [])),
    deleteGrupo: (...a: unknown[]) => h.deleteGrupo(...(a as [])),
    exportarRelatorioLlm: (...a: unknown[]) => h.exportarRelatorioLlm(...(a as [])),
  },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { toast } = await import('sonner');

/** Escopo de cliente devolvido pelo `useTenantScope` mockado acima. */
const ESCOPO = { 'x-customer-id': 'c1' };

// O grid é alvo de teste próprio; aqui só interessa QUE callbacks a Home passa.
vi.mock('./SyntheticUsersGrid', () => ({
  getGroupCount: (g: PersonaGroup) => g.persona_ids?.length ?? 0,
  SyntheticUsersGrid: (props: Record<string, (arg: never) => unknown>) => {
    h.gridProps = props;
    const clusters = props.clusters as unknown as PersonaGroup[];
    return (
      <div data-testid="grid">
        {clusters.map((c) => (
          <button key={c.id} onClick={() => (props.onToggleSelection as (id: string) => void)(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
    );
  },
}));
vi.mock('./SyntheticUsersEmptyState', () => ({
  SyntheticUsersEmptyState: ({ hasFilters, onClearFilters, onOpenSettings }: {
    hasFilters: boolean; onClearFilters: () => void; onOpenSettings?: () => void;
  }) => (
    <div data-testid="empty" data-cta={onOpenSettings ? 'sim' : 'nao'}>
      {hasFilters ? 'com filtro' : 'sem filtro'}
      <button onClick={onClearFilters}>Limpar</button>
    </div>
  ),
}));

const grupo = (over: Partial<PersonaGroup> = {}): PersonaGroup =>
  ({
    id: 'g1', label: 'Executivos', description: 'gestores sênior',
    persona_ids: ['p1', 'p2'],
    ...over,
  }) as PersonaGroup;

beforeEach(() => {
  vi.clearAllMocks();
  h.location = { state: null };
  h.grupos = [grupo()];
  h.gruposLoading = false;
  h.gruposError = null;
  h.personasEnabled = true;
  h.qualiEnabled = true;
  h.deferred = false;
  h.appRole = 'customer-member';
  h.exportarRelatorioLlm.mockImplementation(async () => ({ filename: 'r.md', conteudo: '# r' }));
  h.gridProps = {};
});

describe('HomePersonasView — corpo da página', () => {
  it('mostra o cabeçalho e a grade com os grupos', () => {
    render(<HomePersonasView />);
    expect(screen.getByText('Minhas personas')).toBeInTheDocument();
    expect(screen.getByTestId('grid')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Executivos' })).toBeInTheDocument();
  });

  it('erro no carregamento troca a grade por uma tentativa de recarregar', () => {
    h.gruposError = 'falhou';
    render(<HomePersonasView />);
    expect(screen.getByText('Erro ao carregar personas')).toBeInTheDocument();
    expect(screen.queryByTestId('grid')).not.toBeInTheDocument();
  });

  it('lista vazia depois de carregar mostra o estado vazio', () => {
    h.grupos = [];
    render(<HomePersonasView />);
    expect(screen.getByTestId('empty')).toHaveTextContent('sem filtro');
  });

  it('lista vazia AINDA carregando mantém a grade, não o estado vazio', () => {
    h.grupos = [];
    h.gruposLoading = true;
    render(<HomePersonasView />);
    expect(screen.getByTestId('grid')).toBeInTheDocument();
    expect(screen.queryByTestId('empty')).not.toBeInTheDocument();
  });
});

describe('HomePersonasView — cliente pendente', () => {
  it('sem cliente escolhido, pede o cliente em vez de fingir que não há grupos', () => {
    h.deferred = true;
    h.grupos = [];
    render(<HomePersonasView />);
    expect(
      screen.getByText('Escolha um cliente para ver grupos de personas'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('grid')).not.toBeInTheDocument();
  });

  it('sem cliente escolhido, não mostra carregamento nem erro remanescente', () => {
    h.deferred = true;
    h.grupos = [];
    h.gruposLoading = true;
    h.gruposError = 'falhou';
    render(<HomePersonasView />);
    expect(
      screen.getByText('Escolha um cliente para ver grupos de personas'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('grid')).not.toBeInTheDocument();
    expect(screen.queryByText('Erro ao carregar personas')).not.toBeInTheDocument();
  });

  it('com cliente escolhido, a grade volta sem pedir cliente nenhum', () => {
    render(<HomePersonasView />);
    expect(screen.getByTestId('grid')).toBeInTheDocument();
    expect(screen.queryByText(/Escolha um cliente/)).not.toBeInTheDocument();
  });
});

describe('HomePersonasView — busca', () => {
  it('filtra por rótulo e por descrição, sem diferenciar maiúsculas', async () => {
    const user = userEvent.setup();
    h.grupos = [
      grupo({ id: 'g1', label: 'Executivos', description: 'gestores' }),
      grupo({ id: 'g2', label: 'Jovens', description: 'público sênior' }),
    ];
    render(<HomePersonasView />);
    const busca = screen.getByRole('textbox');

    await user.type(busca, 'EXEC');
    expect(screen.getByRole('button', { name: 'Executivos' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Jovens' })).not.toBeInTheDocument();

    await user.clear(busca);
    await user.type(busca, 'sênior');
    expect(screen.getByRole('button', { name: 'Jovens' })).toBeInTheDocument();
  });

  it('busca sem resultado mostra o estado vazio COM filtro, e limpar restaura', async () => {
    const user = userEvent.setup();
    render(<HomePersonasView />);
    await user.type(screen.getByRole('textbox'), 'zzz');
    expect(screen.getByTestId('empty')).toHaveTextContent('com filtro');

    // ⚠️ Há DOIS "Limpar" na tela quando a busca tem texto: o da própria
    // FilterToolbar e o do estado vazio. O alvo aqui é o segundo — por isso o
    // `within`, e não um `getByRole` global, que acusa ambiguidade.
    await user.click(within(screen.getByTestId('empty')).getByRole('button', { name: 'Limpar' }));
    expect(screen.getByTestId('grid')).toBeInTheDocument();
  });
});

describe('HomePersonasView — seleção', () => {
  it('selecionar um grupo revela a barra com a contagem de personas', async () => {
    const user = userEvent.setup();
    render(<HomePersonasView />);
    expect(screen.queryByText(/selecionados/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Executivos' }));
    expect(await screen.findByText('2 selecionados')).toBeInTheDocument();
  });

  it('clicar de novo tira a seleção', async () => {
    const user = userEvent.setup();
    render(<HomePersonasView />);
    await user.click(screen.getByRole('button', { name: 'Executivos' }));
    await screen.findByText('2 selecionados');
    await user.click(screen.getByRole('button', { name: 'Executivos' }));
    await waitFor(() => expect(screen.queryByText(/selecionados/)).not.toBeInTheDocument());
  });

  it('a rota de origem pré-seleciona os grupos e limpa o state do histórico', () => {
    const replaceState = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    h.location = { state: { selectedGroupIds: ['g1'] } };
    render(<HomePersonasView />);
    expect(screen.getByText('2 selecionados')).toBeInTheDocument();
    expect(replaceState).toHaveBeenCalledWith({}, '');
    replaceState.mockRestore();
  });

  it('grupo selecionado que não existe mais conta zero', () => {
    h.location = { state: { selectedGroupIds: ['fantasma'] } };
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    render(<HomePersonasView />);
    expect(screen.getByText('0 selecionados')).toBeInTheDocument();
  });

  it('iniciar a pesquisa leva a seleção para o setup do Quali', async () => {
    const user = userEvent.setup();
    render(<HomePersonasView />);
    await user.click(screen.getByRole('button', { name: 'Executivos' }));
    await user.click(await screen.findByRole('button', { name: /Iniciar Pesquisa Quali/i }));
    expect(h.navigate).toHaveBeenCalledWith('/quali/setup', {
      state: { preSelectedGroupIds: ['g1'], startAt: 'template' },
    });
  });

  // A seleção só leva grupos à pesquisa: segue a tool de pesquisa do usuário.
  it('com a Quali ligada, o grid mostra o checkbox de seleção', () => {
    render(<HomePersonasView />);
    expect(h.gridProps.selectable).toBe(true);
  });

  it('com a Quali desligada, o grid oculta o checkbox e a barra não aparece', () => {
    h.qualiEnabled = false;
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    h.location = { state: { selectedGroupIds: ['g1'] } };
    render(<HomePersonasView />);
    expect(h.gridProps.selectable).toBe(false);
    expect(screen.queryByText(/selecionados/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Iniciar Pesquisa Quali/i })).not.toBeInTheDocument();
  });
});

describe('HomePersonasView — criar novo', () => {
  it('com a ferramenta ligada, o botão navega para o briefing', async () => {
    const user = userEvent.setup();
    render(<HomePersonasView />);
    await user.click(screen.getByRole('button', { name: /Criar novo/i }));
    expect(h.navigate).toHaveBeenCalledWith('/personas/briefing', {
      state: { startAt: 'briefing' },
    });
  });

});

// Plano com Personas e a tool do USUÁRIO desligada: a área abre em modo leitura
// (spec `personas-somente-leitura-tool-do-usuario`, PRO-06..10).
describe('HomePersonasView — tool do usuário desligada (modo leitura)', () => {
  beforeEach(() => {
    h.personasEnabled = false;
  });

  it('a grade de grupos segue visível', () => {
    render(<HomePersonasView />);
    expect(screen.getByTestId('grid')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Executivos' })).toBeInTheDocument();
  });

  it('oculta o "Criar novo" da barra', () => {
    render(<HomePersonasView />);
    expect(screen.queryByRole('button', { name: /Criar novo/i })).not.toBeInTheDocument();
  });

  it('oculta criar, apagar grupo, baixar grupo e excluir/baixar persona no grid', () => {
    render(<HomePersonasView />);
    expect(h.gridProps.showCreateNewCard).toBe(false);
    expect(h.gridProps.itemActions).toBe('view-only');
    expect(h.gridProps.canDownloadPersona).toBe(false);
    expect(h.gridProps.onDeletePersona).toBeUndefined();
    expect(h.gridProps.selectable).toBe(false);
  });

  it('oculta o "Criar personas" do estado vazio', () => {
    h.grupos = [];
    render(<HomePersonasView />);
    expect(screen.getByTestId('empty')).toHaveAttribute('data-cta', 'nao');
  });

  it('oculta "Iniciar Pesquisa Quali" mesmo com a Quali ligada', async () => {
    const user = userEvent.setup();
    render(<HomePersonasView />);
    await user.click(screen.getByRole('button', { name: 'Executivos' }));
    expect(screen.queryByRole('button', { name: /Iniciar Pesquisa Quali/i })).not.toBeInTheDocument();
  });

  it('com a tool ligada, as ações voltam', () => {
    h.personasEnabled = true;
    render(<HomePersonasView />);
    expect(screen.getByRole('button', { name: /Criar novo/i })).toBeInTheDocument();
    expect(h.gridProps.showCreateNewCard).toBe(true);
    expect(h.gridProps.itemActions).toBe('full');
    expect(h.gridProps.canDownloadPersona).toBe(true);
    expect(h.gridProps.onDeletePersona).toBeTypeOf('function');
  });
});

describe('HomePersonasView — exclusões', () => {
  it('excluir persona no grid: sucesso não avisa nada', async () => {
    render(<HomePersonasView />);
    await (h.gridProps.onDeletePersona as (id: string) => Promise<void>)('p1');
    expect(h.deletePersona).toHaveBeenCalledWith('tok', 'p1', ESCOPO);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('excluir persona em uso (409) tem mensagem própria', async () => {
    h.deletePersona.mockRejectedValueOnce(new ApiError(409, 'em uso'));
    render(<HomePersonasView />);
    await (h.gridProps.onDeletePersona as (id: string) => Promise<void>)('p1');
    expect(toast.error).toHaveBeenCalledWith(
      'Não é possível excluir a persona enquanto houver pesquisas em andamento.',
    );
  });

  it('outro erro ao excluir persona cai na mensagem genérica', async () => {
    h.deletePersona.mockRejectedValueOnce(new Error('rede'));
    render(<HomePersonasView />);
    await (h.gridProps.onDeletePersona as (id: string) => Promise<void>)('p1');
    expect(toast.error).toHaveBeenCalledWith('Erro ao excluir persona.');
  });

  it('excluir grupo pede confirmação nomeando o grupo e a contagem', async () => {
    const user = userEvent.setup();
    render(<HomePersonasView />);
    (h.gridProps.onDeleteRun as (g: PersonaGroup) => void)(grupo());
    expect(await screen.findByText('Executivos')).toBeInTheDocument();
    expect(screen.getByText('2 personas')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Excluir|Confirmar/i }));
    await waitFor(() => {
      expect(h.deletePersonaBulk).toHaveBeenCalledWith('tok', { ids: ['p1', 'p2'] }, ESCOPO);
      expect(h.deleteGrupo).toHaveBeenCalledWith('tok', 'g1', ESCOPO);
      expect(toast.success).toHaveBeenCalledWith('Grupo excluído');
    });
  });

  // ⭐ O GRUPO sai primeiro. Na ordem inversa, um 404/409 no grupo chegava
  // DEPOIS das personas já terem sido apagadas: erro na tela e dado perdido.
  it('falha ao excluir o grupo não apaga as personas', async () => {
    const user = userEvent.setup();
    h.deleteGrupo.mockRejectedValueOnce(new ApiError(404, 'não encontrado'));
    render(<HomePersonasView />);
    (h.gridProps.onDeleteRun as (g: PersonaGroup) => void)(grupo());
    await user.click(await screen.findByRole('button', { name: /Excluir|Confirmar/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro ao excluir grupo.'));
    expect(h.deletePersonaBulk).not.toHaveBeenCalled();
  });

  it('grupo sem personas não chama a exclusão em lote', async () => {

    const user = userEvent.setup();
    render(<HomePersonasView />);
    (h.gridProps.onDeleteRun as (g: PersonaGroup) => void)(grupo({ persona_ids: [] }));
    expect(await screen.findByText('0 personas')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Excluir|Confirmar/i }));
    await waitFor(() => expect(h.deleteGrupo).toHaveBeenCalled());
    expect(h.deletePersonaBulk).not.toHaveBeenCalled();
  });

  it('grupo em uso (409) tem mensagem própria', async () => {
    const user = userEvent.setup();
    h.deleteGrupo.mockRejectedValueOnce(new ApiError(409, 'em uso'));
    render(<HomePersonasView />);
    (h.gridProps.onDeleteRun as (g: PersonaGroup) => void)(grupo());
    await user.click(await screen.findByRole('button', { name: /Excluir|Confirmar/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Não é possível excluir o grupo enquanto houver pesquisas em andamento.',
      ),
    );
  });

  it('outro erro ao excluir grupo cai na mensagem genérica', async () => {
    const user = userEvent.setup();
    h.deleteGrupo.mockRejectedValueOnce(new Error('rede'));
    render(<HomePersonasView />);
    (h.gridProps.onDeleteRun as (g: PersonaGroup) => void)(grupo());
    await user.click(await screen.findByRole('button', { name: /Excluir|Confirmar/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro ao excluir grupo.'));
  });
});

// Spec `api-personas-relatorio-uso-llm`, PRL-22/23.
describe('HomePersonasView — relatório de LLM', () => {
  const exportar = (g: PersonaGroup) =>
    (h.gridProps.onExportLlmReport as (c: PersonaGroup) => void)(g);

  // PRP-09 (spec `api-personas-relatorio-llm-pesquisa`): escondido, não desabilitado.
  it.each(['mjv-member', 'customer-member', 'customer-admin', 'admin'])(
    '%s: o grid não recebe o handler (item escondido)',
    (role) => {
      h.appRole = role;
      render(<HomePersonasView />);
      expect(h.gridProps.onExportLlmReport).toBeUndefined();
    },
  );

  it('mjv-admin: o grid recebe o handler', () => {
    h.appRole = 'mjv-admin';
    render(<HomePersonasView />);
    expect(h.gridProps.onExportLlmReport).toBeTypeOf('function');
  });

  it('mjv-admin baixa o markdown com o nome do backend, no escopo do cliente', async () => {
    h.appRole = 'mjv-admin';
    render(<HomePersonasView />);
    exportar(grupo());
    await waitFor(() => expect(h.baixarTexto).toHaveBeenCalledWith('r.md', '# r', 'text/markdown'));
    expect(h.exportarRelatorioLlm).toHaveBeenCalledWith('tok', 'g1', ESCOPO);
  });

  it('não dispara duas vezes enquanto a primeira está em voo', async () => {
    h.appRole = 'mjv-admin';
    let soltar: (v: { filename: string; conteudo: string }) => void = () => {};
    h.exportarRelatorioLlm.mockImplementationOnce(
      () => new Promise((r) => { soltar = r; }),
    );
    render(<HomePersonasView />);
    exportar(grupo());
    exportar(grupo());
    expect(h.exportarRelatorioLlm).toHaveBeenCalledTimes(1);
    soltar({ filename: 'r.md', conteudo: '# r' });
    await waitFor(() => expect(h.baixarTexto).toHaveBeenCalledTimes(1));
  });

  it('404 mostra o detail do backend no toast', async () => {
    h.appRole = 'mjv-admin';
    const detail = 'Relatório indisponível: este grupo não tem chamadas registradas.';
    h.exportarRelatorioLlm.mockRejectedValueOnce(new ApiError(404, detail));
    render(<HomePersonasView />);
    exportar(grupo());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(detail));
    expect(h.baixarTexto).not.toHaveBeenCalled();
  });

  it('outro erro cai na mensagem genérica', async () => {
    h.appRole = 'mjv-admin';
    h.exportarRelatorioLlm.mockRejectedValueOnce(new ApiError(500, 'boom'));
    render(<HomePersonasView />);
    exportar(grupo());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Não foi possível exportar o relatório. Tente novamente.'),
    );
  });
});
