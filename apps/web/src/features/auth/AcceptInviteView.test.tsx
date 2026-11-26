import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AcceptInviteView } from './AcceptInviteView';
import { jsonResponse } from '@/test/fetch';

const TOKEN = 'Xk3u1n0pQrStUvWxYz-_abcdefghijklmnopqrstuvwxyz012345';
const navigate = vi.fn();

vi.mock('react-router', () => ({
  useParams: () => ({ token: TOKEN }),
  useNavigate: () => navigate,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const PREVIEW = {
  email: 'convidado@acme.com',
  organizationName: 'Acme',
  role: 'customer-member',
};

/** Resposta de erro do api-app: corpo `{ code, message }` com o status real. */
const erro = (status: number, code: string, message: string) =>
  ({
    ok: false,
    status,
    statusText: 'Error',
    text: () => Promise.resolve(JSON.stringify({ code, message })),
  }) as unknown as Response;

/** Roteia por método: GET é o preview, POST é o aceite. */
function fetchRoteado(get: Response, post: Response = jsonResponse(undefined)) {
  return vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve((init?.method ?? 'GET') === 'GET' ? get : post),
  );
}

async function preencherEEnviar(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Seu nome'), 'Ana Lima');
  await user.type(screen.getByLabelText('Senha'), 'SenhaBoa1');
  await user.type(screen.getByLabelText('Confirmar senha'), 'SenhaBoa1');
  await user.click(screen.getByRole('button', { name: 'Ativar acesso' }));
}

beforeEach(() => {
  vi.restoreAllMocks();
  navigate.mockClear();
});

describe('AcceptInviteView — validação do link', () => {
  it('mostra a organização e o e-mail do convite', async () => {
    globalThis.fetch = fetchRoteado(jsonResponse(PREVIEW));

    render(<AcceptInviteView />);

    expect(await screen.findByText('Ativar seu acesso')).toBeInTheDocument();
    expect(screen.getByText('convidado@acme.com')).toBeInTheDocument();
    expect(screen.getByText(/Acme/)).toBeInTheDocument();
  });

  // ⚠️ O e-mail é do convite. Deixá-lo editável daria a quem tem o link o poder
  // de criar conta para outro endereço.
  it('o e-mail não é editável', async () => {
    globalThis.fetch = fetchRoteado(jsonResponse(PREVIEW));

    render(<AcceptInviteView />);
    await screen.findByText('convidado@acme.com');

    expect(screen.queryByLabelText(/e-?mail/i)).not.toBeInTheDocument();
  });

  it('o token NUNCA aparece na tela', async () => {
    globalThis.fetch = fetchRoteado(jsonResponse(PREVIEW));

    const { container } = render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');

    expect(container.textContent).not.toContain(TOKEN);
    expect(document.title).not.toContain(TOKEN);
  });

  it('busca sem Authorization — quem aceita não tem sessão', async () => {
    const fetchMock = fetchRoteado(jsonResponse(PREVIEW));
    globalThis.fetch = fetchMock;

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');

    const headers = (fetchMock.mock.calls[0]![1] as RequestInit | undefined)?.headers ?? {};
    expect(JSON.stringify(headers)).not.toContain('Authorization');
  });

  // ⚠️ RN-CLA-019 — as quatro causas respondem o MESMO 410, e a tela não pode
  // inventar a distinção que o backend esconde de propósito.
  it('410 mostra a mesma mensagem, sem revelar a causa', async () => {
    globalThis.fetch = fetchRoteado(
      erro(410, 'INVITATION_INVALID', 'Este convite não é mais válido.'),
    );

    render(<AcceptInviteView />);

    expect(await screen.findByText('Este convite não é mais válido')).toBeInTheDocument();
    const texto = document.body.textContent!.toLowerCase();
    for (const palavra of ['expirad', 'revogad', 'já foi usado', 'não existe']) {
      expect(texto).not.toContain(palavra);
    }
  });

  // ⚠️ Falha nossa NÃO pode virar "convite inválido": mandaria a pessoa pedir
  // outro convite para resolver um problema que não é dela, e queimar o link
  // que funciona.
  it('falha de rede não é tratada como convite inválido', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('network down'));

    render(<AcceptInviteView />);

    expect(await screen.findByText('Não foi possível validar o convite')).toBeInTheDocument();
    expect(screen.getByText(/seu convite continua válido/i)).toBeInTheDocument();
    expect(screen.queryByText('Este convite não é mais válido')).not.toBeInTheDocument();
  });

  it('502 também cai no estado de indisponível, não no de inválido', async () => {
    globalThis.fetch = fetchRoteado({
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      text: () => Promise.resolve('upstream'),
    } as unknown as Response);

    render(<AcceptInviteView />);

    expect(await screen.findByText('Não foi possível validar o convite')).toBeInTheDocument();
  });
});

describe('AcceptInviteView — aceite', () => {
  it('envia nome e senha e volta para o login, sem autologin', async () => {
    const user = userEvent.setup();
    const fetchMock = fetchRoteado(jsonResponse(PREVIEW), jsonResponse(undefined));
    globalThis.fetch = fetchMock;

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');
    await preencherEEnviar(user);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));

    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'POST');
    expect(post![0]).toContain(`/app/invitations/${TOKEN}/accept`);
    expect(JSON.parse((post![1] as RequestInit).body as string)).toEqual({
      name: 'Ana Lima',
      password: 'SenhaBoa1',
    });
  });

  // D10 — nenhuma sessão é emitida no aceite. Se um dia alguém guardar token
  // aqui, este teste é o que reclama.
  it('não guarda sessão alguma', async () => {
    const user = userEvent.setup();
    globalThis.fetch = fetchRoteado(jsonResponse(PREVIEW));

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');
    await preencherEEnviar(user);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(Object.keys(localStorage)).toHaveLength(0);
  });

  it('senha fora da política bloqueia o envio', async () => {
    const user = userEvent.setup();
    const fetchMock = fetchRoteado(jsonResponse(PREVIEW));
    globalThis.fetch = fetchMock;

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');

    await user.type(screen.getByLabelText('Seu nome'), 'Ana');
    await user.type(screen.getByLabelText('Senha'), 'fraca');
    await user.type(screen.getByLabelText('Confirmar senha'), 'fraca');

    expect(screen.getByRole('button', { name: 'Ativar acesso' })).toBeDisabled();
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit)?.method === 'POST')).toBe(false);
  });

  it('confirmação divergente bloqueia o envio e avisa', async () => {
    const user = userEvent.setup();
    globalThis.fetch = fetchRoteado(jsonResponse(PREVIEW));

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');

    await user.type(screen.getByLabelText('Seu nome'), 'Ana');
    await user.type(screen.getByLabelText('Senha'), 'SenhaBoa1');
    await user.type(screen.getByLabelText('Confirmar senha'), 'SenhaBoa2');

    expect(screen.getByRole('button', { name: 'Ativar acesso' })).toBeDisabled();
  });

  it('sem nome não envia', async () => {
    const user = userEvent.setup();
    globalThis.fetch = fetchRoteado(jsonResponse(PREVIEW));

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');

    await user.type(screen.getByLabelText('Senha'), 'SenhaBoa1');
    await user.type(screen.getByLabelText('Confirmar senha'), 'SenhaBoa1');

    expect(screen.getByRole('button', { name: 'Ativar acesso' })).toBeDisabled();
  });

  // D11 — o convite é legítimo e a pessoa não errou nada; a organização ficou
  // sem licença entre o convite e o aceite. A tela aponta quem resolve.
  it('409 leva à tela de sem licença, distinta da de convite inválido', async () => {
    const user = userEvent.setup();
    globalThis.fetch = fetchRoteado(
      jsonResponse(PREVIEW),
      erro(409, 'INVITATION_NO_SEAT', 'A sua organização está sem licenças disponíveis.'),
    );

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');
    await preencherEEnviar(user);

    expect(await screen.findByText('A organização está sem licenças')).toBeInTheDocument();
    expect(screen.getByText(/Fale com quem administra a sua organização/i)).toBeInTheDocument();
    expect(screen.getByText(/Seu convite continua bom/i)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('410 no aceite leva à mesma tela de convite inválido do GET', async () => {
    const user = userEvent.setup();
    globalThis.fetch = fetchRoteado(
      jsonResponse(PREVIEW),
      erro(410, 'INVITATION_INVALID', 'Este convite não é mais válido.'),
    );

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');
    await preencherEEnviar(user);

    expect(await screen.findByText('Este convite não é mais válido')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('o token não vai no corpo do aceite — ele já está no path', async () => {
    const user = userEvent.setup();
    const fetchMock = fetchRoteado(jsonResponse(PREVIEW));
    globalThis.fetch = fetchMock;

    render(<AcceptInviteView />);
    await screen.findByText('Ativar seu acesso');
    await preencherEEnviar(user);

    await waitFor(() => expect(navigate).toHaveBeenCalled());
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'POST');
    expect((post![1] as RequestInit).body).not.toContain(TOKEN);
  });
});
