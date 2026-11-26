import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BulkInviteMembersModal } from './BulkInviteMembersModal';
import { ApiError } from '@/lib/api';

// `sonner` é mockado para poder afirmar sobre os toasts de sucesso e de erro.
// ⚠️ `@/lib/api` NÃO é mockado: o `catch` do submit distingue os dois caminhos
// com `err instanceof ApiError`, e um duplo do módulo quebraria essa checagem.
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
const { toast } = await import('sonner');

function setup(overrides: Partial<React.ComponentProps<typeof BulkInviteMembersModal>> = {}) {
  const onInvite = vi.fn(async () => {});
  const onOpenChange = vi.fn();
  render(
    <BulkInviteMembersModal
      open={true}
      onOpenChange={onOpenChange}
      seatsLimit={10}
      seatsUsed={0}
      onInvite={onInvite}
      {...overrides}
    />,
  );
  return { onInvite, onOpenChange };
}

describe('BulkInviteMembersModal', () => {
  it('mantém "Convidar" desabilitado sem nenhum email', () => {
    setup();
    expect(screen.getByRole('button', { name: /Convidar/i })).toBeDisabled();
  });

  it('habilita "Convidar" ao digitar um email válido sem pressionar Enter', async () => {
    const user = userEvent.setup();
    setup();
    const submit = screen.getByRole('button', { name: /Convidar/i });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText(/Email do convidado/i), 'diogo.miranda@outlook.com');

    expect(submit).toBeEnabled();
  });

  it('envia o email digitado (draft não commitado) ao clicar em Convidar', async () => {
    const user = userEvent.setup();
    const { onInvite, onOpenChange } = setup();

    await user.type(screen.getByLabelText(/Email do convidado/i), 'diogo.miranda@outlook.com');
    await user.click(screen.getByRole('button', { name: /Convidar/i }));

    expect(onInvite).toHaveBeenCalledWith([
      { email: 'diogo.miranda@outlook.com', role: 'customer-member' },
    ]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('mantém desabilitado enquanto o email é inválido', async () => {
    const user = userEvent.setup();
    setup();
    const submit = screen.getByRole('button', { name: /Convidar/i });

    await user.type(screen.getByLabelText(/Email do convidado/i), 'diogo.miranda');
    expect(submit).toBeDisabled();
  });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Ampliação da onda A (spec sonar-web-cobertura-gate-80, T8). Os 4 testes acima
 * cobrem o caminho do draft único; daqui pra baixo entram chips, colagem,
 * limite de assentos e os dois caminhos de erro do submit.
 * ──────────────────────────────────────────────────────────────────────────── */

const input = () => screen.getByLabelText(/Email do convidado/i);
const convidar = () => screen.getByRole('button', { name: /Convidar|Enviando/i });

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe('BulkInviteMembersModal — chips', () => {
  it('Enter commita o email como chip e limpa o draft', async () => {
    const user = userEvent.setup();
    setup();
    await user.type(input(), 'ana@acme.com{Enter}');
    expect(screen.getByLabelText(/Perfil de ana@acme.com/i)).toBeInTheDocument();
    expect(input()).toHaveValue('');
  });

  it('Enter com email inválido mostra "Email inválido." e não cria chip', async () => {
    const user = userEvent.setup();
    setup();
    await user.type(input(), 'ana@acme{Enter}');
    expect(screen.getByText('Email inválido.')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Perfil de/i)).not.toBeInTheDocument();
    // Voltar a digitar limpa o aviso.
    await user.type(input(), 'x');
    expect(screen.queryByText('Email inválido.')).not.toBeInTheDocument();
  });

  it('Enter com draft vazio não faz nada', async () => {
    const user = userEvent.setup();
    setup();
    await user.type(input(), '{Enter}');
    expect(screen.queryByLabelText(/Perfil de/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Email inválido.')).not.toBeInTheDocument();
  });

  it('Backspace com o input vazio remove o último chip', async () => {
    const user = userEvent.setup();
    setup();
    await user.type(input(), 'ana@acme.com{Enter}bruno@acme.com{Enter}');
    expect(screen.getByLabelText(/Perfil de bruno@acme.com/i)).toBeInTheDocument();
    await user.type(input(), '{Backspace}');
    expect(screen.queryByLabelText(/Perfil de bruno@acme.com/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Perfil de ana@acme.com/i)).toBeInTheDocument();
  });

  it('Backspace sem chip nenhum não quebra', async () => {
    const user = userEvent.setup();
    setup();
    await user.type(input(), '{Backspace}');
    expect(convidar()).toBeDisabled();
  });

  it('vírgula commita a parte da esquerda e mantém a da direita no draft', () => {
    setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,bru' } });
    expect(screen.getByLabelText(/Perfil de ana@acme.com/i)).toBeInTheDocument();
    expect(input()).toHaveValue('bru');
  });

  it('vírgula com email inválido à esquerda sinaliza o erro', () => {
    setup();
    fireEvent.change(input(), { target: { value: 'ana@acme,' } });
    expect(screen.getByText('Email inválido.')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Perfil de/i)).not.toBeInTheDocument();
  });

  it('vírgula sozinha não commita nada', () => {
    setup();
    fireEvent.change(input(), { target: { value: ',' } });
    expect(screen.queryByLabelText(/Perfil de/i)).not.toBeInTheDocument();
    expect(input()).toHaveValue('');
  });

  it('emails repetidos não viram chip duas vezes', () => {
    setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,ANA@acme.com,' } });
    expect(screen.getAllByLabelText(/Perfil de ana@acme.com/i)).toHaveLength(1);
  });

  it('o chip trunca em 16 caracteres mas mantém o email completo no title', () => {
    setup();
    fireEvent.change(input(), { target: { value: 'nome.bem.comprido@empresa.com.br,' } });
    const rotulo = screen.getByTitle('nome.bem.comprido@empresa.com.br');
    expect(rotulo).toHaveTextContent('nome.bem.comprid…');
  });

  it('email curto não é truncado', () => {
    setup();
    fireEvent.change(input(), { target: { value: 'a@b.com,' } });
    expect(screen.getByTitle('a@b.com')).toHaveTextContent('a@b.com');
  });

  it('o botão de remover do chip tira o convite', async () => {
    const user = userEvent.setup();
    setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    await user.click(screen.getByRole('button', { name: /Remover ana@acme.com/i }));
    expect(screen.queryByLabelText(/Perfil de ana@acme.com/i)).not.toBeInTheDocument();
  });

  it('colar emails separados por espaço, vírgula ou ponto-e-vírgula cria vários chips', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(input());
    await user.paste('ana@acme.com bruno@acme.com;carla@acme.com');
    expect(screen.getByLabelText(/Perfil de ana@acme.com/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Perfil de bruno@acme.com/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Perfil de carla@acme.com/i)).toBeInTheDocument();
  });

  it('colar um único email sem separador cai no fluxo normal de digitação', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(input());
    await user.paste('ana@acme.com');
    // Sem separador o handler não intercepta: vira draft, não chip.
    expect(input()).toHaveValue('ana@acme.com');
    expect(screen.queryByLabelText(/Perfil de/i)).not.toBeInTheDocument();
  });
});

// ⚠️ Este bloco SUBSTITUI o antigo "nome por convite" (11/09/2026). O campo de
// nome saiu do modal por decisão de produto (D7): quem escolhe o próprio nome é
// a pessoa convidada, na tela de aceite. Os três casos de lá — nome aparado no
// payload, nome vazio, chip + draft juntos — não descreviam mais nada que exista.
// O terceiro sobreviveu, porque a propriedade dele é sobre o LOTE, não sobre o nome.
describe('BulkInviteMembersModal — perfil por convite', () => {
  it('o padrão é User (customer-member), sem ninguém escolher nada', async () => {
    const user = userEvent.setup();
    const { onInvite } = setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });

    expect(screen.getByLabelText(/Perfil de ana@acme.com/i)).toHaveValue('customer-member');

    await user.click(convidar());
    expect(onInvite).toHaveBeenCalledWith([
      { email: 'ana@acme.com', role: 'customer-member' },
    ]);
  });

  // A razão de o seletor existir: sem ele, convidar um admin exigia convidar
  // como user e promover depois, em duas telas.
  it('escolher Admin leva customer-admin no payload', async () => {
    const user = userEvent.setup();
    const { onInvite } = setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    fireEvent.change(screen.getByLabelText(/Perfil de ana@acme.com/i), {
      target: { value: 'customer-admin' },
    });

    await user.click(convidar());
    expect(onInvite).toHaveBeenCalledWith([
      { email: 'ana@acme.com', role: 'customer-admin' },
    ]);
  });

  it('cada linha tem o seu perfil — trocar uma não mexe na outra', async () => {
    const user = userEvent.setup();
    const { onInvite } = setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,bruno@acme.com,' } });
    fireEvent.change(screen.getByLabelText(/Perfil de ana@acme.com/i), {
      target: { value: 'customer-admin' },
    });

    await user.click(convidar());
    expect(onInvite).toHaveBeenCalledWith([
      { email: 'ana@acme.com', role: 'customer-admin' },
      { email: 'bruno@acme.com', role: 'customer-member' },
    ]);
  });

  it('o formulário NÃO pede nome', () => {
    setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });

    expect(screen.queryByLabelText(/nome/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/nome/i)).not.toBeInTheDocument();
  });

  it('chip commitado mais draft válido são enviados juntos', async () => {
    const user = userEvent.setup();
    const { onInvite } = setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    fireEvent.change(input(), { target: { value: 'bruno@acme.com' } });
    await user.click(convidar());
    expect(onInvite).toHaveBeenCalledWith([
      { email: 'ana@acme.com', role: 'customer-member' },
      { email: 'bruno@acme.com', role: 'customer-member' },
    ]);
  });
});

describe('BulkInviteMembersModal — limite de assentos', () => {
  it('mostra o contador de assentos disponíveis', () => {
    setup({ seatsLimit: 10, seatsUsed: 7 });
    expect(screen.getByText('0 de 3 assentos disponíveis')).toBeInTheDocument();
  });

  it('excedendo o limite, avisa e bloqueia o envio', () => {
    setup({ seatsLimit: 10, seatsUsed: 9 });
    // 1 assento livre. Dos três emails, `addEmails` só commita o primeiro — o
    // laço quebra em `next.length >= seatsAvailable`. O terceiro fica como
    // draft pendente válido, e é ele que leva a contagem a 2 contra 1 assento.
    fireEvent.change(input(), { target: { value: 'ana@acme.com,bruno@acme.com,carla@acme.com' } });
    expect(screen.getByText('2 de 1 assentos disponíveis')).toBeInTheDocument();
    expect(screen.getByText(/Excede o limite de assentos/i)).toBeInTheDocument();
    expect(convidar()).toBeDisabled();
  });

  it('sem assento livre, o input fica desabilitado com o placeholder do limite', () => {
    setup({ seatsLimit: 5, seatsUsed: 5 });
    expect(input()).toBeDisabled();
    expect(input()).toHaveAttribute('placeholder', 'Limite de assentos atingido');
  });

  it('hideSeatsCap troca o contador de assentos pela contagem de convites', () => {
    setup({ hideSeatsCap: true, seatsLimit: 1, seatsUsed: 1 });
    expect(screen.queryByText(/assentos disponíveis/i)).not.toBeInTheDocument();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    expect(screen.getByText('1 convite')).toBeInTheDocument();
    fireEvent.change(input(), { target: { value: 'bruno@acme.com,' } });
    expect(screen.getByText('2 convites')).toBeInTheDocument();
  });

  it('hideSeatsCap ignora o cap: convida acima do limite nominal', async () => {
    const user = userEvent.setup();
    const { onInvite } = setup({ hideSeatsCap: true, seatsLimit: 1, seatsUsed: 1 });
    fireEvent.change(input(), { target: { value: 'ana@acme.com,bruno@acme.com,' } });
    expect(convidar()).toBeEnabled();
    await user.click(convidar());
    expect(onInvite).toHaveBeenCalledWith([
      { email: 'ana@acme.com', role: 'customer-member' },
      { email: 'bruno@acme.com', role: 'customer-member' },
    ]);
  });
});

describe('BulkInviteMembersModal — envio', () => {
  it('sucesso no singular fecha o modal e avisa "1 convite enviado"', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    await user.click(convidar());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 convite enviado'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('sucesso no plural usa "convites enviados"', async () => {
    const user = userEvent.setup();
    setup();
    fireEvent.change(input(), { target: { value: 'ana@acme.com,bruno@acme.com,' } });
    await user.click(convidar());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 convites enviados'));
  });

  it('erro genérico avisa e mantém o modal aberto', async () => {
    const user = userEvent.setup();
    const onInvite = vi.fn(async () => { throw new Error('rede'); });
    const { onOpenChange } = setup({ onInvite });
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    await user.click(convidar());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Não foi possível enviar os convites'),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('ApiError NÃO gera toast próprio — o hook já exibiu as mensagens', async () => {
    const user = userEvent.setup();
    const onInvite = vi.fn(async () => { throw new ApiError(409, 'já é membro'); });
    const { onOpenChange } = setup({ onInvite });
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    await user.click(convidar());
    await waitFor(() => expect(onInvite).toHaveBeenCalled());
    expect(toast.error).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('mostra "Enviando..." enquanto o onInvite não resolve', async () => {
    const user = userEvent.setup();
    let resolver: (() => void) | undefined;
    const onInvite = vi.fn(() => new Promise<void>((res) => { resolver = () => res(); }));
    setup({ onInvite });
    fireEvent.change(input(), { target: { value: 'ana@acme.com,' } });
    await user.click(convidar());
    expect(await screen.findByRole('button', { name: /Enviando\.\.\./i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Cancelar/i })).toBeDisabled();
    resolver?.();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('Cancelar fecha sem enviar', async () => {
    const user = userEvent.setup();
    const { onInvite, onOpenChange } = setup();
    await user.click(screen.getByRole('button', { name: /Cancelar/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onInvite).not.toHaveBeenCalled();
  });
});

describe('BulkInviteMembersModal — toggle de boas-vindas e reabertura', () => {
  it('o toggle só aparece quando estado e callback são fornecidos', () => {
    setup();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('com estado e callback, o toggle renderiza', () => {
    setup({ welcomeEmailEnabled: true, onWelcomeEmailChange: vi.fn() });
    expect(screen.getByRole('switch')).toBeInTheDocument();
  });

  it('reabrir limpa chips, draft e aviso de inválido', () => {
    const onInvite = vi.fn(async () => {});
    const { rerender } = render(
      <BulkInviteMembersModal
        open
        onOpenChange={vi.fn()}
        seatsLimit={10}
        seatsUsed={0}
        onInvite={onInvite}
      />,
    );
    fireEvent.change(input(), { target: { value: 'ana@acme.com,bru' } });
    expect(screen.getByLabelText(/Perfil de ana@acme.com/i)).toBeInTheDocument();

    const props = {
      onOpenChange: vi.fn(), seatsLimit: 10, seatsUsed: 0, onInvite,
    };
    rerender(<BulkInviteMembersModal open={false} {...props} />);
    rerender(<BulkInviteMembersModal open {...props} />);

    expect(screen.queryByLabelText(/Perfil de ana@acme.com/i)).not.toBeInTheDocument();
    expect(input()).toHaveValue('');
  });
});
