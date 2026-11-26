import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PersonaProfile } from './types';

/**
 * ARQUIVO NOVO AO LADO de `UsersView.test.tsx`.
 *
 * O vizinho cobre o render de grupos e o drag-and-drop, e para isso amarra
 * `usePersonaEditing` a `{}` e `PersonaDeleteDialogs`/`GroupQuestionsModal` a
 * `null`. Isso deixa fora de alcance, a partir de lá, o fluxo de "Concluir"
 * (que é onde vivem as chamadas de API e o `catch`), a renomeação de grupo e o
 * painel de perguntas. Este arquivo tem mocks próprios para esses caminhos.
 */
const h = vi.hoisted(() => ({
  isMobile: false,
  review: null as { groups: { id: string; label: string; description?: string }[] } | null,
  personas: [] as unknown[],
  loadingPersonas: false,
  setReview: vi.fn(),
  navigate: vi.fn(),
  updateGrupoBulk: vi.fn(async () => {}),
  deletePersonaBulk: vi.fn(async () => {}),
}));

vi.mock('react-router', () => ({ useNavigate: () => h.navigate }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@aira/ui/components/use-mobile', () => ({ useIsMobile: () => h.isMobile }));
vi.mock('@/providers/ReviewContext', () => ({
  useReview: () => ({ review: h.review, setReview: h.setReview }),
}));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ accessToken: 'tok' }) }));
// Escopo de cliente das mutações. Os demais exports ficam REAIS — mock parcial
// deste módulo quebraria quem importa `useTenant`/`TenantProvider`.
vi.mock('@/providers/TenantProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/providers/TenantProvider')>();
  return {
    ...actual,
    useTenantScope: () => ({
      deferred: false,
      customerHeaders: { 'x-customer-id': 'c1' },
      scopeKey: 'c1',
    }),
  };
});
vi.mock('@/providers/PersonaGruposProvider', () => ({
  usePersonaGruposContext: () => ({ grupos: [] }),
}));
vi.mock('@/features/synthetic-users/hooks/use-personas', () => ({
  usePersonas: () => ({ personas: h.personas, loading: h.loadingPersonas, refetch: vi.fn() }),
}));
vi.mock('@/features/synthetic-users/services/personas-api', () => ({
  personasApi: {
    updateGrupoBulk: (...a: unknown[]) => h.updateGrupoBulk(...(a as [])),
    deletePersonaBulk: (...a: unknown[]) => h.deletePersonaBulk(...(a as [])),
    deletePersona: vi.fn(async () => {}),
  },
}));
vi.mock('@/hooks/use-persona-editing', () => ({ usePersonaEditing: () => ({}) }));
vi.mock('@/lib/avatar', () => ({ generateAvatar: () => 'avatar.svg' }));
vi.mock('@/features/synthetic-users/components/PersonaExplorerModal', () => ({
  PersonaExplorerModal: () => null,
}));
vi.mock('@/components/shared/PersonaDeleteDialogs', () => ({ PersonaDeleteDialogs: () => null }));
// Diferente do vizinho: aqui o modal de perguntas é observável, para provar
// que o painel recebe as perguntas certas e devolve a alteração.
vi.mock('./components/GroupQuestionsModal', () => ({
  GroupQuestionsModal: ({ open, questions, onQuestionsChange, groupId }: {
    open: boolean; questions: string[]; groupId?: string;
    onQuestionsChange?: (id: string, q: string[]) => void;
  }) => (open ? (
    <div data-testid="questions-modal">
      <span>{questions.join('|')}</span>
      <button onClick={() => onQuestionsChange?.(groupId ?? '', ['nova'])}>trocar</button>
    </div>
  ) : null),
}));

import { UsersView } from './UsersView';
const { toast } = await import('sonner');

/** Escopo de cliente que o `useTenantScope` mockado devolve — toda mutação o carimba. */
const ESCOPO = { 'x-customer-id': 'c1' };


const persona = (over: Partial<PersonaProfile> & { id: string; nome: string }): PersonaProfile =>
  ({
    idade: 30, sexo: 'Feminino', classe: 'B', escolaridade: 'Superior',
    estadoCivil: 'Solteira', filhos: 0, profissao: 'Designer', cidade: 'São Paulo',
    resumo: 'resumo', bairro: 'Centro', cargo: 'Pleno', rendaFamiliar: 'R$ 5.000',
    idadeFilhos: '', narrativa: {},
    personalidade: {
      ocean: { openness: 1, conscientiousness: 1, extraversion: 1, agreeableness: 1, neuroticism: 1 },
    },
    axiomas: {}, conhecimento: { pontos: [] },
    ...over,
  }) as PersonaProfile;

const concluir = () => screen.getAllByRole('button', { name: /Concluir/i })[0]!;

beforeEach(() => {
  vi.clearAllMocks();
  h.isMobile = false;
  h.loadingPersonas = false;
  h.review = { groups: [{ id: 'g1', label: 'Grupo A' }] };
  h.personas = [persona({ id: 'p1', nome: 'Ana Souza' }), persona({ id: 'p2', nome: 'Bruno Lima' })];
});

describe('UsersView — carregamento', () => {
  it('enquanto carrega, mostra esqueletos e omite a contagem', () => {
    h.loadingPersonas = true;
    const { container } = render(<UsersView />);
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(screen.queryByText(/perfis selecionados/)).not.toBeInTheDocument();
  });

  it('carregado, mostra a contagem de selecionados', () => {
    render(<UsersView />);
    expect(screen.getByText(/perfis selecionados/)).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });
});

describe('UsersView — Concluir', () => {
  it('salva o grupo das selecionadas e apaga as não selecionadas', async () => {
    const user = userEvent.setup();
    render(<UsersView />);
    // Tira a Ana da seleção pelo checkbox do card.
    const checkboxes = screen.getAllByRole('checkbox');
    await user.click(checkboxes[0]!);

    await user.click(concluir());

    await waitFor(() => {
      expect(h.updateGrupoBulk).toHaveBeenCalledWith('tok', { ids: ['p2'], grupo: 'Grupo A' }, ESCOPO);
      expect(h.deletePersonaBulk).toHaveBeenCalledWith('tok', { ids: ['p1'] }, ESCOPO);
    });
  });

  it('todas selecionadas: só grava o grupo, não apaga ninguém', async () => {
    const user = userEvent.setup();
    render(<UsersView />);
    await user.click(concluir());
    await waitFor(() =>
      expect(h.updateGrupoBulk).toHaveBeenCalledWith('tok', { ids: ['p1', 'p2'], grupo: 'Grupo A' }, ESCOPO),
    );
    expect(h.deletePersonaBulk).not.toHaveBeenCalled();
  });

  it('nenhuma selecionada: só apaga, não grava grupo', async () => {
    const user = userEvent.setup();
    render(<UsersView />);
    for (const cb of screen.getAllByRole('checkbox')) await user.click(cb);
    await user.click(concluir());
    await waitFor(() =>
      expect(h.deletePersonaBulk).toHaveBeenCalledWith('tok', { ids: ['p1', 'p2'] }, ESCOPO),

    );
    expect(h.updateGrupoBulk).not.toHaveBeenCalled();
  });

  it('avisa, atualiza a revisão e navega levando os grupos', async () => {
    const user = userEvent.setup();
    render(<UsersView />);
    await user.click(concluir());
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith('Personas salvas!', expect.anything());
      expect(h.setReview).toHaveBeenCalled();
      expect(h.navigate).toHaveBeenCalledWith('/personas', {
        state: { selectedGroupIds: ['g1'] },
      });
    });
  });

  it('a revisão salva leva só as personas ainda selecionadas em cada grupo', async () => {
    const user = userEvent.setup();
    render(<UsersView />);
    await user.click(screen.getAllByRole('checkbox')[0]!);
    await user.click(concluir());
    await waitFor(() => expect(h.setReview).toHaveBeenCalled());
    const salvo = h.setReview.mock.calls[0]![0] as { groups: { personaIds: string[] }[] };
    expect(salvo.groups[0]!.personaIds).not.toContain('p1');
  });

  it('falha na API avisa e NÃO navega', async () => {
    const user = userEvent.setup();
    h.updateGrupoBulk.mockRejectedValueOnce(new Error('rede'));
    render(<UsersView />);
    await user.click(concluir());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro ao salvar seleção de personas'));
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('o botão trava durante o salvamento e destrava depois', async () => {
    const user = userEvent.setup();
    let resolver: (() => void) | undefined;
    h.updateGrupoBulk.mockImplementationOnce(
      () => new Promise<void>((res) => { resolver = () => res(); }),
    );
    render(<UsersView />);
    await user.click(concluir());
    await waitFor(() => expect(concluir()).toBeDisabled());
    resolver?.();
    await waitFor(() => expect(concluir()).toBeEnabled());
  });

  it('sem revisão no contexto, não tenta atualizar a revisão', async () => {
    const user = userEvent.setup();
    h.review = null;
    h.personas = [];
    render(<UsersView />);
    await user.click(concluir());
    await waitFor(() => expect(h.navigate).toHaveBeenCalled());
    expect(h.setReview).not.toHaveBeenCalled();
  });
});

describe('UsersView — seleção', () => {
  it('desmarcar e remarcar devolve a contagem original', async () => {
    const user = userEvent.setup();
    render(<UsersView />);
    const cb = screen.getAllByRole('checkbox')[0]!;
    await user.click(cb);
    expect(screen.getByText('1')).toBeInTheDocument();
    await user.click(cb);
    expect(screen.getByText('2')).toBeInTheDocument();
  });
});
