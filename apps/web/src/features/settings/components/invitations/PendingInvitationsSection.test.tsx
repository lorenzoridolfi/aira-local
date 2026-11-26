import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PendingInvitationsSection } from './PendingInvitationsSection';
import type { PendingInvitation } from '../../types';

function convite(over: Partial<PendingInvitation> = {}): PendingInvitation {
  return {
    id: 'inv-1',
    email: 'convidado@acme.com',
    role: 'customer-member',
    // 3 dias e 1 hora: o relógio do teste anda entre montar a fixture e
    // renderizar, e a validade arredonda para baixo — exatos 3 dias viraria
    // "2 dias" pelos milissegundos gastos no caminho.
    expiresAt: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(),
    createdAt: new Date().toISOString(),
    invitedBy: 'Ana Lima',
    ...over,
  };
}

function montar(over: Partial<React.ComponentProps<typeof PendingInvitationsSection>> = {}) {
  const onResend = vi.fn();
  const onRevoke = vi.fn();
  render(
    <PendingInvitationsSection
      invitations={[convite()]}
      onResend={onResend}
      onRevoke={onRevoke}
      canManage
      {...over}
    />,
  );
  return { onResend, onRevoke };
}

describe('PendingInvitationsSection', () => {
  it('lista e-mail, perfil e validade restante', () => {
    montar();

    expect(screen.getByText('convidado@acme.com')).toBeInTheDocument();
    expect(screen.getByText('user')).toBeInTheDocument();
    expect(screen.getByText('expira em 3 dias')).toBeInTheDocument();
  });

  it('mostra quem convidou', () => {
    montar();

    expect(screen.getByText(/convidado por Ana Lima/i)).toBeInTheDocument();
  });

  it('usa o mesmo vocabulário da lista de usuários para o perfil', () => {
    montar({ invitations: [convite({ role: 'customer-admin' })] });

    expect(screen.getByText('admin')).toBeInTheDocument();
  });

  it('reenviar e revogar chamam os callbacks com o id', async () => {
    const user = userEvent.setup();
    const { onResend, onRevoke } = montar();

    await user.click(screen.getByRole('button', { name: /^Reenviar$/i }));
    expect(onResend).toHaveBeenCalledWith('inv-1');

    await user.click(screen.getByRole('button', { name: /Revogar convite de convidado@acme.com/i }));
    expect(onRevoke).toHaveBeenCalledWith('inv-1');
  });

  // Numa lista com vários convites, "Revogar" sozinho não diz qual sai.
  it('a ação de revogar nomeia o convite', () => {
    montar({
      invitations: [convite(), convite({ id: 'inv-2', email: 'outro@acme.com' })],
    });

    expect(
      screen.getByRole('button', { name: /Revogar convite de convidado@acme.com/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Revogar convite de outro@acme.com/i }),
    ).toBeInTheDocument();
  });

  // AC 2 da CLA-US-04 — o normal é não haver convite pendente; uma caixa vazia
  // dizendo isso seria ruído permanente na tela.
  it('sem convite, não renderiza nada', () => {
    const { container } = render(
      <PendingInvitationsSection invitations={[]} onResend={vi.fn()} onRevoke={vi.fn()} canManage />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('canManage false esconde as ações, mas mantém a lista', () => {
    montar({ canManage: false });

    expect(screen.getByText('convidado@acme.com')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reenviar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Revogar/i })).not.toBeInTheDocument();
  });

  it('carregando sem dados mostra esqueleto', () => {
    render(
      <PendingInvitationsSection
        invitations={[]}
        loading
        onResend={vi.fn()}
        onRevoke={vi.fn()}
        canManage
      />,
    );

    expect(screen.getByLabelText('Carregando convites pendentes')).toBeInTheDocument();
  });

  // Revalidação após uma mutação reabre o loading; trocar a lista por esqueleto
  // nessa hora seria pisca-pisca a cada revogação.
  it('carregando COM dados mantém a lista na tela', () => {
    montar({ loading: true });

    expect(screen.queryByLabelText('Carregando convites pendentes')).not.toBeInTheDocument();
    expect(screen.getByText('convidado@acme.com')).toBeInTheDocument();
  });

  // Travar o botão de um convite não pode travar o dos outros.
  it('a ação em andamento desabilita só a linha dela', async () => {
    const user = userEvent.setup();
    let liberar: () => void = () => {};
    const onRevoke = vi.fn(() => new Promise<void>((resolve) => { liberar = resolve; }));
    render(
      <PendingInvitationsSection
        invitations={[convite(), convite({ id: 'inv-2', email: 'outro@acme.com' })]}
        onResend={vi.fn()}
        onRevoke={onRevoke}
        canManage
      />,
    );

    const linhas = screen.getAllByRole('row');
    const linhaDoOutro = linhas.find((l) => within(l).queryByText('outro@acme.com'))!;

    await user.click(screen.getByRole('button', { name: /Revogar convite de convidado@acme.com/i }));

    await waitFor(() =>
      expect(within(linhaDoOutro).getByRole('button', { name: /^Reenviar$/i })).toBeEnabled(),
    );

    liberar();
  });

  // ⚠️ O DTO do backend não tem token; a tela também não pode inventar um.
  it('não renderiza token nem hash', () => {
    const { container } = render(
      <PendingInvitationsSection
        invitations={[convite()]}
        onResend={vi.fn()}
        onRevoke={vi.fn()}
        canManage
      />,
    );

    expect(container.textContent?.toLowerCase()).not.toContain('token');
    expect(container.textContent?.toLowerCase()).not.toContain('hash');
  });
});
