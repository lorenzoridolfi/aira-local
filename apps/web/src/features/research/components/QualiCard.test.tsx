import type { ComponentProps } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { QualiCard, QualiListItem, type QualiCardData } from './QualiCard';
import { ReviewProvider } from '@/providers/ReviewContext';

// sonner toasts não precisam renderizar nada nos testes.
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const mockNavigate = vi.fn();
vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

const research: QualiCardData = {
  id: 'ent-1',
  title: 'Pesquisa de satisfação',
  generated_at: '2026-04-23T10:00:00.000Z',
  participants: 12,
};

function renderCard(props?: Partial<ComponentProps<typeof QualiCard>>) {
  return render(
    <MemoryRouter>
      <ReviewProvider>
        <QualiCard research={research} {...props} />
      </ReviewProvider>
    </MemoryRouter>,
  );
}

function renderListItem(props?: Partial<ComponentProps<typeof QualiListItem>>) {
  return render(
    <MemoryRouter>
      <ReviewProvider>
        <QualiListItem research={research} {...props} />
      </ReviewProvider>
    </MemoryRouter>,
  );
}

/** Abre o dropdown e clica em "Apagar", que deve abrir o modal de confirmação. */
async function openDeleteModal(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Mais opções' }));
  await user.click(await screen.findByText('Apagar'));
}

describe('QualiCard (grid) — onOpen', () => {
  it('com onOpen: clicar no card chama onOpen com o id da pesquisa', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn().mockResolvedValue(undefined);
    const { container } = renderCard({ onOpen });

    await user.click(container.firstElementChild!);

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('ent-1'));
  });

  it('com onOpen: clicar 2x rapidamente chama onOpen apenas 1x (guarda isOpening)', async () => {
    const user = userEvent.setup();
    let resolve!: () => void;
    const onOpen = vi.fn().mockImplementation(
      () =>
        new Promise<void>((res) => {
          resolve = res;
        }),
    );
    const { container } = renderCard({ onOpen });

    const card = container.firstElementChild!;
    await user.click(card);
    await user.click(card);

    resolve();
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
  });

  it('sem onOpen: clicar navega para /quali/:id/research', async () => {
    const user = userEvent.setup();
    mockNavigate.mockClear();
    const { container } = renderCard();

    await user.click(container.firstElementChild!);

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/quali/ent-1/research'));
  });
});

describe('QualiListItem — onOpen', () => {
  it('com onOpen: clicar na row chama onOpen com o id da pesquisa', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn().mockResolvedValue(undefined);
    renderListItem({ onOpen });

    await user.click(screen.getByRole('button', { name: /pesquisa de satisfação/i }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('ent-1'));
  });

  it('com onOpen: clicar 2x rapidamente chama onOpen apenas 1x (guarda isOpening)', async () => {
    const user = userEvent.setup();
    let resolve!: () => void;
    const onOpen = vi.fn().mockImplementation(
      () =>
        new Promise<void>((res) => {
          resolve = res;
        }),
    );
    renderListItem({ onOpen });

    const row = screen.getByRole('button', { name: /pesquisa de satisfação/i });
    await user.click(row);
    await user.click(row);

    resolve();
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
  });

  it('sem onOpen: clicar navega para /quali/:id/research', async () => {
    const user = userEvent.setup();
    mockNavigate.mockClear();
    renderListItem();

    await user.click(screen.getByRole('button', { name: /pesquisa de satisfação/i }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/quali/ent-1/research'));
  });
});

describe('QualiCard (grid) — apagar', () => {
  it('clicar em Apagar abre o modal e não chama onDelete ainda', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderCard({ onDelete });

    await openDeleteModal(user);

    expect(await screen.findByText('Apagar "Pesquisa de satisfação"?')).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('confirmar no modal chama onDelete com o id da pesquisa', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderCard({ onDelete });

    await openDeleteModal(user);

    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Apagar' }));

    await waitFor(() => expect(onDelete).toHaveBeenCalledWith('ent-1'));
  });

  it('cancelar no modal não chama onDelete', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderCard({ onDelete });

    await openDeleteModal(user);

    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(onDelete).not.toHaveBeenCalled();
  });
});

// Sem `onDelete` (Quali desligada), o card e a linha não oferecem "Apagar" —
// e o ⋮ do card, cuja única opção é essa, também some.
describe('QualiCard / QualiListItem — sem onDelete', () => {
  it('o card não mostra o menu "Mais opções" nem "Apagar"', () => {
    renderCard();

    expect(screen.queryByRole('button', { name: 'Mais opções' })).not.toBeInTheDocument();
    expect(screen.queryByText('Apagar')).not.toBeInTheDocument();
  });

  it('a linha da lista não mostra o botão "Apagar"', () => {
    renderListItem();

    expect(screen.queryByRole('button', { name: 'Apagar' })).not.toBeInTheDocument();
  });
});

// A seleção segue a tool de pesquisa do usuário: sem ela o /quali não passa
// `onToggleSelection` e o checkbox some do card E da linha (a linha deixava um
// checkbox desabilitado).
describe('QualiCard / QualiListItem — checkbox de seleção', () => {
  it('com onToggleSelection o card mostra o checkbox', () => {
    renderCard({ onToggleSelection: vi.fn() });
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  it('com onToggleSelection a linha mostra o checkbox', () => {
    renderListItem({ onToggleSelection: vi.fn() });
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  it('sem onToggleSelection o card não mostra o checkbox', () => {
    renderCard();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('sem onToggleSelection a linha não mostra o checkbox', () => {
    renderListItem();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

describe('QualiCard (grid) — baixar e trocar tag', () => {
  it('sem nenhuma ação o ⋮ não aparece', () => {
    renderCard();
    expect(screen.queryByRole('button', { name: 'Mais opções' })).not.toBeInTheDocument();
  });

  it('Baixar abre as opções do resultado e passa o tipo escolhido, sem abrir a pesquisa', async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    const onOpen = vi.fn();
    renderCard({ onDownload, onOpen });

    await user.click(screen.getByRole('button', { name: 'Mais opções' }));
    await user.click(await screen.findByText('Baixar'));
    // Clique sem mover o ponteiro: no jsdom o movimento fecha o submenu.
    fireEvent.click(await screen.findByText('Dados da amostra'));

    expect(onDownload).toHaveBeenCalledWith('ent-1', 'amostra');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('o badge mostra a tag gravada na pesquisa', () => {
    renderCard({ research: { ...research, tags: ['Vibra'] } });
    expect(screen.getByText('Vibra')).toBeInTheDocument();
  });

  it('Trocar tag usa o menu de tags das personas e grava a escolhida', async () => {
    const user = userEvent.setup();
    const onChangeTags = vi.fn();
    renderCard({ research: { ...research, tags: ['Vibra'] }, onChangeTags, knownTags: ['Ipiranga'] });

    await user.click(screen.getByRole('button', { name: 'Mais opções' }));
    await user.click(await screen.findByText('Trocar tag'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Ipiranga' }));

    expect(onChangeTags).toHaveBeenCalledWith('ent-1', ['Ipiranga']);
  });
});

// Spec `api-personas-relatorio-llm-pesquisa`, PRP-09/10. Quem decide o papel é a Home: o
// card só mostra o item quando recebe o handler.
describe('QualiCard (grid) — relatório de LLM', () => {
  it('sem o handler, o item não aparece no menu', async () => {
    const user = userEvent.setup();
    renderCard({ onDownload: vi.fn() });
    await user.click(screen.getByRole('button', { name: 'Mais opções' }));
    expect(screen.queryByRole('menuitem', { name: /Exportar relatório de LLM/ })).not.toBeInTheDocument();
  });

  it('com o handler, o item aparece e chama com a pesquisa, sem abri-la', async () => {
    const user = userEvent.setup();
    const onExportLlmReport = vi.fn();
    const onOpen = vi.fn();
    renderCard({ onExportLlmReport, onOpen, onDelete: vi.fn() });
    await user.click(screen.getByRole('button', { name: 'Mais opções' }));
    await user.click(screen.getByRole('menuitem', { name: /Exportar relatório de LLM/ }));
    expect(onExportLlmReport).toHaveBeenCalledWith(research);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('só com o handler, o menu ⋮ já aparece', () => {
    renderCard({ onExportLlmReport: vi.fn() });
    expect(screen.getByRole('button', { name: 'Mais opções' })).toBeInTheDocument();
  });
});

describe('QualiListItem — os ícones da linha', () => {
  it('Baixar abre as mesmas opções do card', async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    renderListItem({ onDownload });

    await user.click(screen.getByRole('button', { name: 'Baixar' }));
    await user.click(await screen.findByText('Baixar tudo'));

    expect(onDownload).toHaveBeenCalledWith('ent-1', 'tudo');
  });

  it('o ícone de tag troca a tag sem marcar a linha', async () => {
    const user = userEvent.setup();
    const onChangeTags = vi.fn();
    const onToggleSelection = vi.fn();
    renderListItem({
      research: { ...research, tags: ['Vibra'] },
      onChangeTags,
      onToggleSelection,
      knownTags: ['Ipiranga'],
    });

    await user.click(screen.getByRole('button', { name: 'Trocar tag' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ipiranga' }));

    expect(onChangeTags).toHaveBeenCalledWith('ent-1', ['Ipiranga']);
    expect(onToggleSelection).not.toHaveBeenCalled();
  });

  it('sem tag, o ícone diz que adiciona', () => {
    renderListItem({ onChangeTags: vi.fn() });
    expect(screen.getByRole('button', { name: 'Adicionar tag' })).toBeInTheDocument();
  });

  it('mostra o grupo sob o título e o público na contagem', () => {
    renderListItem({ research: { ...research, groupName: 'Ouvintes Mundo Livre', groupType: 'b2c' } });

    expect(screen.getByText('Ouvintes Mundo Livre')).toBeInTheDocument();
    // B2C, o ponto e o número são nós do mesmo span: compara o texto dele.
    const contagem = (_: string, el: Element | null) => el?.tagName === 'SPAN' && /^B2C\s*·\s*12$/.test(el.textContent ?? '');
    expect(screen.getAllByText(contagem).length).toBeGreaterThan(0);
  });
});

describe('QualiCard (grid) — grupo e rodapé', () => {
  it('mostra o nome do grupo sob "Quali" e "B2B · 12" no rodapé', () => {
    renderCard({
      research: { ...research, groupName: 'Em dúvida sobre Alelo', groupType: 'b2b' },
    });

    const nome = screen.getByText('Em dúvida sobre Alelo');
    expect(nome).toHaveClass('truncate');
    expect(nome).toHaveAttribute('title', 'Em dúvida sobre Alelo');
    expect(screen.getByText(/B2B/)).toHaveTextContent('B2B·12');
  });

  it('sem grupo, só a contagem, ainda alinhada à direita', () => {
    renderCard();

    expect(screen.queryByText(/B2B|B2C/)).not.toBeInTheDocument();
    expect(screen.getByText('12')).toHaveClass('ml-auto');
  });

  it('a tag fica à esquerda e a contagem com o público à direita', () => {
    renderCard({ research: { ...research, tags: ['Alelo & EC'], groupType: 'b2c' } });

    expect(screen.getByText('Alelo & EC')).toBeInTheDocument();
    expect(screen.getByText(/B2C/)).toHaveClass('ml-auto');
  });
});
