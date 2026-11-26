import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter } from 'react-router';
import { ForgotPasswordView } from './ForgotPasswordView';
import { COPY } from '@/lib/ui/copy';

const h = vi.hoisted(() => ({ navigate: vi.fn() }));

// Só `useNavigate` é substituído: `Link` e `useSearchParams` continuam reais,
// alimentados pelo MemoryRouter — é ele que define o `?token=` de cada cenário.
vi.mock('react-router', async () => {
  const real = await vi.importActual<typeof import('react-router')>('react-router');
  return { ...real, useNavigate: () => h.navigate };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));
const { toast } = await import('sonner');

function setup(token?: string) {
  const rota = token === undefined ? '/forgot-password' : `/forgot-password?token=${token}`;
  render(
    <MemoryRouter initialEntries={[rota]}>
      <ForgotPasswordView />
    </MemoryRouter>,
  );
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('ForgotPasswordView — estado inicial pela URL', () => {
  it('sem token, abre no pedido de recuperação', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Recuperar acesso' })).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
  });

  it('token vazio também cai no pedido', () => {
    setup('');
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
  });

  it('token de verdade abre o formulário de nova senha', () => {
    setup('abc123');
    expect(screen.getByRole('heading', { name: 'Definir nova senha' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nova senha')).toBeInTheDocument();
  });

  it('os três slugs de erro abrem a tela correspondente', () => {
    setup('expired');
    expect(screen.getByRole('heading', { name: 'Este link expirou' })).toBeInTheDocument();
    expect(screen.getByText(/valem por 30 minutos/i)).toBeInTheDocument();
  });

  it('slug "used" avisa que o link é de uso único', () => {
    setup('used');
    expect(screen.getByRole('heading', { name: 'Este link já foi usado' })).toBeInTheDocument();
    expect(screen.getByText(/funciona uma única vez/i)).toBeInTheDocument();
  });

  it('slug "invalid" avisa que não deu para validar', () => {
    setup('invalid');
    expect(screen.getByRole('heading', { name: 'Link inválido' })).toBeInTheDocument();
    expect(screen.getByText(/Confira se você abriu o mais recente/i)).toBeInTheDocument();
  });

  it('o link de voltar ao login aparece em qualquer estado', () => {
    setup();
    expect(screen.getByRole('link', { name: /Voltar ao login/i })).toHaveAttribute('href', '/login');
  });
});

describe('ForgotPasswordView — pedido de link', () => {
  it('o botão só habilita com algo digitado', async () => {
    const user = userEvent.setup();
    setup();
    const botao = screen.getByRole('button', { name: /Enviar link de recuperação/i });
    expect(botao).toBeDisabled();
    await user.type(screen.getByLabelText('E-mail'), 'a');
    expect(botao).toBeEnabled();
  });

  it('email válido chama a API e passa para a tela de confirmação', async () => {
    const user = userEvent.setup();
    setup();
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@acme.com' } });
    await user.click(screen.getByRole('button', { name: /Enviar link de recuperação/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/auth/forgot-password'),
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(await screen.findByText(/Se houver uma conta para esse e-mail/i)).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(COPY.success.passwordReset);
  });

  it('email malformado nem chega à API', async () => {
    const user = userEvent.setup();
    setup();
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@acme' } });
    await user.click(screen.getByRole('button', { name: /Enviar link de recuperação/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(fetchMock).not.toHaveBeenCalled();
    // Continua na mesma tela.
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
  });

  it('falha da API mantém a tela e avisa com a mensagem genérica', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    setup();
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@acme.com' } });
    await user.click(screen.getByRole('button', { name: /Enviar link de recuperação/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
  });
});

describe('ForgotPasswordView — definir nova senha', () => {
  const preencher = (senha: string, confirmacao: string) => {
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: senha } });
    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: confirmacao } });
  };
  const redefinir = () => screen.getByRole('button', { name: /Redefinir senha/i });

  it('senha fraca mantém o botão travado', () => {
    setup('abc123');
    preencher('123', '123');
    expect(redefinir()).toBeDisabled();
  });

  it('senhas diferentes travam o botão e mostram o aviso', () => {
    setup('abc123');
    preencher('SenhaForte123', 'OutraCoisa456');
    expect(screen.getByText(COPY.errors.password.mismatch)).toBeInTheDocument();
    expect(redefinir()).toBeDisabled();
  });

  it('confirmação vazia não mostra aviso de divergência', () => {
    setup('abc123');
    preencher('SenhaForte123', '');
    expect(screen.queryByText(COPY.errors.password.mismatch)).not.toBeInTheDocument();
  });

  it('senha forte e confirmada libera o envio e leva à tela de sucesso', async () => {
    const user = userEvent.setup();
    setup('abc123');
    preencher('SenhaForte123', 'SenhaForte123');
    expect(redefinir()).toBeEnabled();
    await user.click(redefinir());

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/auth/reset-password'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'abc123', password: 'SenhaForte123' }),
        }),
      ),
    );
    expect(await screen.findByRole('heading', { name: 'Senha redefinida' })).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(COPY.success.passwordChanged);
  });

  it('a tela de sucesso leva ao login', async () => {
    const user = userEvent.setup();
    setup('abc123');
    preencher('SenhaForte123', 'SenhaForte123');
    await user.click(redefinir());
    await user.click(await screen.findByRole('button', { name: /Ir para o login/i }));
    expect(h.navigate).toHaveBeenCalledWith('/login');
  });
});

describe('ForgotPasswordView — códigos de erro do backend viram slug na URL', () => {
  const casos: Array<[string | undefined, string]> = [
    ['TOKEN_EXPIRED', 'expired'],
    ['TOKEN_USED', 'used'],
    ['QUALQUER_OUTRO', 'invalid'],
    [undefined, 'invalid'],
  ];

  it.each(casos)('código %s redireciona para ?token=%s', async (code, slug) => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({ ok: false, json: async () => (code ? { code } : {}) });
    setup('abc123');
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: 'SenhaForte123' } });
    await user.click(screen.getByRole('button', { name: /Redefinir senha/i }));
    await waitFor(() => expect(h.navigate).toHaveBeenCalledWith(`/forgot-password?token=${slug}`));
  });

  it('corpo de erro que não é JSON também cai em "invalid"', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({ ok: false, json: async () => { throw new Error('não é JSON'); } });
    setup('abc123');
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: 'SenhaForte123' } });
    await user.click(screen.getByRole('button', { name: /Redefinir senha/i }));
    await waitFor(() =>
      expect(h.navigate).toHaveBeenCalledWith('/forgot-password?token=invalid'),
    );
  });
});

describe('ForgotPasswordView — pedir novo link', () => {
  it('volta para o pedido e limpa o token da URL', async () => {
    const user = userEvent.setup();
    setup('expired');
    await user.click(screen.getByRole('button', { name: /Pedir novo link/i }));
    expect(h.navigate).toHaveBeenCalledWith('/forgot-password');
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
  });
});
