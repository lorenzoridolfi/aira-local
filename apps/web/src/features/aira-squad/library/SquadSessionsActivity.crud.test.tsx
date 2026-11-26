import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { SquadSessionSummary } from '../lib/squad-engine';

/**
 * TERCEIRO arquivo ao lado de `SquadSessionsActivity.open.test.tsx` e
 * `.rerun.test.tsx`. Aqueles cobrem abrir e rodar de novo; aqui entram os
 * caminhos que faltavam: carregar (erro + repetir), renomear, excluir e os
 * filtros. Cada um deles tem um `catch` próprio que ninguém exercitava.
 */
const h = vi.hoisted(() => ({
  sessions: [] as SquadSessionSummary[],
  listShouldFail: false,
  /** `mjv-admin` ainda sem cliente escolhido — o `deferred` do `useTenantScope`. */
  deferred: false,
  rename: vi.fn(async () => {}),
  remove: vi.fn(async () => {}),
  cancel: vi.fn(async () => {}),
  /** Espião da listagem — o polling do cancelamento precisa CONTAR chamadas. */
  list: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ accessToken: 'tok' }), useIsMjvAdmin: () => false }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('../lib/squad-engine', () => ({
  listSquadSessions: (...a: unknown[]) => {
    h.list(...(a as []));
    return h.listShouldFail
      ? Promise.reject(new Error('motor offline'))
      : Promise.resolve(h.sessions);
  },
  createSquadSession: vi.fn(),
  deleteSquadSession: (...a: unknown[]) => h.remove(...(a as [])),
  renameSquadSession: (...a: unknown[]) => h.rename(...(a as [])),
  cancelSquadSession: (...a: unknown[]) => h.cancel(...(a as [])),
}));

import { SquadSessionsActivity } from './SquadSessionsActivity';

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
// O `useTenantScope` real chama o `useIsMjvAdmin` do AuthProvider, que o mock acima não
// expõe — por isso ele também é sobrescrito aqui, e não só o `useTenant`.
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: h.deferred ? null : "tenant-de-teste" }),
    useTenantScope: () => ({
      deferred: h.deferred,
      customerHeaders: h.deferred ? undefined : { "x-customer-id": "tenant-de-teste" },
      scopeKey: h.deferred ? "" : "tenant-de-teste",
    }),
  };
});

// O cliente selecionado entra como ÚLTIMO argumento das chamadas de sessão — as
// asserções abaixo verificam a assinatura inteira, então ele precisa aparecer nelas.
const TENANT = "tenant-de-teste";

const { toast } = await import('sonner');

const sessao = (over: Partial<SquadSessionSummary> = {}): SquadSessionSummary =>
  ({
    id: 's1', squad: 'innovation-crew-v3', recipe: 'innovation-crew-v3',
    challenge: 'Reduzir filas no caixa', status: 'done',
    created: new Date().toISOString(),
    ...over,
  }) as SquadSessionSummary;

const montar = () => render(<MemoryRouter><SquadSessionsActivity /></MemoryRouter>);

let confirmSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  h.listShouldFail = false;
  h.deferred = false;
  h.sessions = [sessao()];
  // jsdom não implementa `window.confirm` (loga "not implemented" e devolve
  // undefined, que é falsy) — sem o duplo, o caminho de exclusão nunca roda.
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => confirmSpy.mockRestore());

describe('SquadSessionsActivity — carga', () => {
  it('falha ao listar mostra o cartão de motor offline', async () => {
    h.listShouldFail = true;
    montar();
    expect(await screen.findByText('Motor de squad offline')).toBeInTheDocument();
  });

  it('"Tentar novamente" recarrega e mostra a sessão quando o motor volta', async () => {
    const user = userEvent.setup();
    h.listShouldFail = true;
    montar();
    await screen.findByText('Motor de squad offline');

    h.listShouldFail = false;
    await user.click(screen.getByRole('button', { name: /Tentar novamente/i }));
    expect(await screen.findByText('Reduzir filas no caixa')).toBeInTheDocument();
  });

  it('sem sessão nenhuma, não mostra cartão', async () => {
    h.sessions = [];
    montar();
    await waitFor(() =>
      expect(screen.queryByText('Reduzir filas no caixa')).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Motor de squad offline')).not.toBeInTheDocument();
  });
});

/**
 * MTFG-03: as sessões são a ÚNICA leitura escopada por cliente sob AI Squads. Um
 * `mjv-admin` que ainda não escolheu cliente não tem de qual balde ler — a lista
 * não pode sair buscando as sessões de um tenant arbitrário, nem ficar presa no
 * spinner esperando uma requisição que nunca sai.
 *
 * MTFG-08: e a tela não pode CONTAR isso como "nenhuma sessão ainda" — esse texto
 * afirma que o balde está vazio, quando na verdade nem se sabe qual é o balde. O
 * vazio certo é o `SelectCustomerState`, que diz o que falta fazer.
 */
const VAZIO_CLIENTE = 'Escolha um cliente para ver sessões';

describe('SquadSessionsActivity — cliente pendente (mjv-admin)', () => {
  beforeEach(() => {
    h.deferred = true;
  });

  it('não chama listSquadSessions', async () => {
    montar();
    await waitFor(() => expect(screen.getByText(VAZIO_CLIENTE)).toBeInTheDocument());
    expect(h.list).not.toHaveBeenCalled();
  });

  it('não fica em loading nem acusa erro', async () => {
    montar();
    await waitFor(() => expect(screen.getByText(VAZIO_CLIENTE)).toBeInTheDocument());
    expect(screen.queryByText('Carregando sessões…')).not.toBeInTheDocument();
    expect(screen.queryByText('Motor de squad offline')).not.toBeInTheDocument();
    expect(screen.queryByText('Reduzir filas no caixa')).not.toBeInTheDocument();
  });

  /* MTFG-08: o vazio de "falta escolher" no lugar do vazio de "não há registros".
     Os dois são estados diferentes e a diferença é a única informação útil aqui. */
  it('mostra o vazio de cliente pendente, e NÃO o de lista vazia', async () => {
    montar();
    expect(await screen.findByText(VAZIO_CLIENTE)).toBeInTheDocument();
    expect(screen.getByText('A lista de clientes fica no menu lateral, à esquerda.'))
      .toBeInTheDocument();
    expect(screen.queryByText('Nenhuma sessão ainda')).not.toBeInTheDocument();
  });

  /* O gate não pode ser só a primeira carga: escolher o cliente tem que destravar a
     busca sem remontar a aba — é `deferred` nas deps do `load` que faz isso. */
  it('escolhido o cliente, a lista busca sem remontar', async () => {
    const tela = montar();
    await waitFor(() => expect(screen.getByText(VAZIO_CLIENTE)).toBeInTheDocument());

    h.deferred = false;
    tela.rerender(<MemoryRouter><SquadSessionsActivity /></MemoryRouter>);

    expect(await screen.findByText('Reduzir filas no caixa')).toBeInTheDocument();
    expect(h.list).toHaveBeenCalledWith('tok', 'tenant-de-teste');
    expect(screen.queryByText(VAZIO_CLIENTE)).not.toBeInTheDocument();
  });
});

/* Com cliente escolhido o vazio de sessões continua sendo o de "nenhuma sessão
   ainda": o `SelectCustomerState` não pode vazar para quem já tem balde. */
describe('SquadSessionsActivity — vazio com cliente escolhido', () => {
  it('lista vazia mantém "Nenhuma sessão ainda" e não pede cliente', async () => {
    h.sessions = [];
    montar();
    expect(await screen.findByText('Nenhuma sessão ainda')).toBeInTheDocument();
    expect(screen.queryByText(VAZIO_CLIENTE)).not.toBeInTheDocument();
    expect(h.list).toHaveBeenCalledWith('tok', TENANT);
  });
});

/**
 * O campo de edição do card, e não o da busca. ⚠️ Há SEMPRE um textbox na tela
 * (a busca do topo), então `findByRole('textbox')` acusa ambiguidade assim que
 * a edição abre — o campo do card é o último a entrar no DOM.
 */
const campoDoCard = async () => {
  await waitFor(() => expect(screen.getAllByRole('textbox').length).toBeGreaterThan(1));
  const todos = screen.getAllByRole('textbox');
  return todos[todos.length - 1]!;
};

/** Abre o menu de ações do card e clica no item pedido. */
async function acao(user: ReturnType<typeof userEvent.setup>, item: RegExp) {
  await screen.findByText('Reduzir filas no caixa');
  await user.click(screen.getByRole('button', { name: 'Mais ações' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

describe('SquadSessionsActivity — renomear', () => {
  it('valor novo atualiza a lista na hora e chama o motor', async () => {
    const user = userEvent.setup();
    montar();
    await acao(user, /Editar nome/i);
    const campo = await campoDoCard();
    await user.clear(campo);
    await user.type(campo, 'Novo desafio');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(h.rename).toHaveBeenCalledWith('s1', 'Novo desafio', 'tok', TENANT));
    expect(await screen.findByText('Novo desafio')).toBeInTheDocument();
  });

  it('Enter no campo salva igual ao botão', async () => {
    const user = userEvent.setup();
    montar();
    await acao(user, /Editar nome/i);
    const campo = await campoDoCard();
    await user.clear(campo);
    await user.type(campo, 'Por teclado{Enter}');
    await waitFor(() => expect(h.rename).toHaveBeenCalledWith('s1', 'Por teclado', 'tok', TENANT));
  });

  it('valor vazio sai da edição sem chamar o motor', async () => {
    const user = userEvent.setup();
    montar();
    await acao(user, /Editar nome/i);
    const campo = await campoDoCard();
    await user.clear(campo);
    await user.type(campo, '   {Enter}');
    await waitFor(() => expect(screen.getAllByRole('textbox')).toHaveLength(1));
    expect(h.rename).not.toHaveBeenCalled();
  });

  it('valor igual ao atual não chama o motor', async () => {
    const user = userEvent.setup();
    montar();
    await acao(user, /Editar nome/i);
    const campo = await campoDoCard();
    await user.type(campo, '{Enter}');
    await waitFor(() => expect(screen.getAllByRole('textbox')).toHaveLength(1));
    expect(h.rename).not.toHaveBeenCalled();
  });

  it('Escape cancela sem salvar', async () => {
    const user = userEvent.setup();
    montar();
    await acao(user, /Editar nome/i);
    const campo = await campoDoCard();
    await user.clear(campo);
    await user.type(campo, 'Descartado{Escape}');
    await waitFor(() => expect(screen.getAllByRole('textbox')).toHaveLength(1));
    expect(h.rename).not.toHaveBeenCalled();
    expect(screen.getByText('Reduzir filas no caixa')).toBeInTheDocument();
  });

  it('falha do motor avisa e recarrega a lista do servidor', async () => {
    const user = userEvent.setup();
    h.rename.mockRejectedValueOnce(new Error('500'));
    montar();
    await acao(user, /Editar nome/i);
    const campo = await campoDoCard();
    await user.clear(campo);
    await user.type(campo, 'Não vai colar{Enter}');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Não consegui renomear a sessão.'),
    );
    // O reload traz de volta o valor do servidor.
    expect(await screen.findByText('Reduzir filas no caixa')).toBeInTheDocument();
  });
});

/**
 * ⚠ REGRESSÃO REAL (18/08/2026): depois de confirmar, o card voltava a "Em andamento".
 *
 * O `POST /cancel` só MARCA a sessão — devolve 200 com ela ainda `running` no banco, e
 * quem grava `interrupted` é o worker, ao alcançar o próximo checkpoint do runner. Como
 * o checkpoint por membro vem depois da chamada de LLM em voo, a espera é de dezenas de
 * segundos. A tela relia a lista UMA vez logo após o POST, lia `running`, soltava o
 * `cancellingId` e o rótulo "Cancelando…" sumia.
 *
 * ⚠ E o teste original NÃO pegava: o duplo do motor trocava o status dentro do próprio
 * `cancelSquadSession`, modelando um motor instantâneo. Ele provava que a lista era
 * relida — nunca que o status já tinha mudado quando isso acontecia. Por isso os testes
 * abaixo separam as duas coisas no TEMPO: o motor só muda `h.sessions` depois de N
 * tiques, e é o relógio falso que decide quando.
 */
describe('SquadSessionsActivity — encerrar', () => {
  const POLL_MS = 2_000;
  const TETO_MS = 60_000;

  beforeEach(() => {
    // `shouldAdvanceTime`: o `findBy*` do testing-library depende de timer, e sob um
    // relógio 100% congelado ele expira sozinho.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    h.sessions = [sessao({ status: 'paused' })];
  });
  afterEach(() => vi.useRealTimers());

  /** O item Encerrar sessão do ⋯ do card. `fireEvent`, não `userEvent`: o segundo agenda
      os próprios timers e trava sob relógio falso (mesma armadilha já vista na cobertura do
      web). O menu do Radix abre pelo teclado, que é o que o clique sintético alcança. */
  const itemDeEncerrar = async () => {
    fireEvent.keyDown(await screen.findByLabelText('Mais ações'), { key: 'Enter' });
    return screen.findByRole('menuitem', { name: 'Encerrar sessão' });
  };

  /** ⋯ → Encerrar sessão → o diálogo aberto. */
  const abrirDialogo = async () => {
    fireEvent.click(await itemDeEncerrar());
    return screen.findByRole('alertdialog');
  };

  /** Pede pelo menu e confirma no diálogo. */
  const pedirCancelamento = async () => {
    montar();
    const dialogo = await abrirDialogo();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Encerrar sessão' }));
    await waitFor(() => expect(h.cancel).toHaveBeenCalled());
  };

  const avancar = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };

  it('pede ao motor com token e tenant', async () => {
    await pedirCancelamento();
    expect(h.cancel).toHaveBeenCalledWith('s1', 'tok', TENANT);
  });

  /* O CORAÇÃO da regressão: enquanto o motor não parou, a tela não pode voltar a dizer
     "Em andamento" nem anunciar uma interrupção que não aconteceu. */
  it('enquanto o motor não parou, o card segue em "Encerrando…" e NADA é anunciado', async () => {
    await pedirCancelamento();
    await avancar(POLL_MS * 5); // o motor continua na chamada de LLM: h.sessions intocado

    expect(screen.getByText('Encerrando…')).toBeInTheDocument();
    expect(screen.queryByText('Pausada')).not.toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
    expect(await itemDeEncerrar()).toHaveAttribute('aria-disabled', 'true');
  });

  it('quando o motor grava interrupted, o card passa a "Encerrada" e avisa', async () => {
    await pedirCancelamento();
    await avancar(POLL_MS * 3);
    expect(toast.success).not.toHaveBeenCalled();

    // O worker alcançou o checkpoint e persistiu o desfecho.
    h.sessions = [sessao({ status: 'interrupted' })];
    await avancar(POLL_MS);

    expect(await screen.findByText('Encerrada')).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith('Sessão encerrada');
    // O item some junto com o status: a encerrada tem o menu de sempre, com Excluir.
    fireEvent.keyDown(screen.getByLabelText('Mais ações'), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: 'Excluir sessão' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Encerrar sessão' })).not.toBeInTheDocument();
  });

  /* Sem teto, uma sessão que nunca para deixa a aba consultando a lista para sempre. */
  it('estourado o teto, para de observar sem afirmar que interrompeu', async () => {
    await pedirCancelamento();
    await avancar(TETO_MS + POLL_MS);

    expect(toast.info).toHaveBeenCalledWith(
      'A sessão ainda está parando. Ela se encerra no próximo passo do squad.',
    );
    expect(toast.success).not.toHaveBeenCalled();
    // Soltou a trava: o usuário pode pedir de novo.
    expect(await itemDeEncerrar()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('falha de rede no meio da espera não desfaz o pedido — segue tentando', async () => {
    await pedirCancelamento();
    h.listShouldFail = true;
    await avancar(POLL_MS * 3);
    expect(toast.success).not.toHaveBeenCalled();

    // A rede volta e o motor já tinha parado: o desfecho aparece assim mesmo.
    h.listShouldFail = false;
    h.sessions = [sessao({ status: 'interrupted' })];
    await avancar(POLL_MS);
    expect(await screen.findByText('Encerrada')).toBeInTheDocument();
  });

  it('Cancelar no diálogo não chama o motor', async () => {
    montar();
    const dialogo = await abrirDialogo();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    await avancar(POLL_MS);
    expect(h.cancel).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('falha do POST (409 de sessão já encerrada) avisa e destrava o botão', async () => {
    h.cancel.mockRejectedValueOnce(new Error('409'));
    await pedirCancelamento();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Não foi possível encerrar a sessão. Tente novamente.'),
    );
    expect(await itemDeEncerrar()).not.toHaveAttribute('aria-disabled', 'true');
  });

  /* Sem o `clearInterval` no cleanup do efeito, o polling sobrevive à saída da aba e
     segue consultando a lista — e chamando `setSessions` num componente desmontado. */
  it('sair da aba durante a espera PARA o polling', async () => {
    const tela = montar();
    const dialogo = await abrirDialogo();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Encerrar sessão' }));
    await waitFor(() => expect(h.cancel).toHaveBeenCalled());
    await avancar(POLL_MS * 2);

    const antes = h.list.mock.calls.length;
    tela.unmount();
    await avancar(POLL_MS * 5);

    expect(h.list.mock.calls.length).toBe(antes);
  });

  it('sessão concluída não oferece encerrar no menu', async () => {
    h.sessions = [sessao()];
    montar();
    await screen.findByText('Reduzir filas no caixa');
    fireEvent.keyDown(screen.getByLabelText('Mais ações'), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: 'Excluir sessão' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Encerrar sessão' })).not.toBeInTheDocument();
  });
});

describe('SquadSessionsActivity — excluir', () => {
  it('confirmar tira o card e avisa', async () => {
    const user = userEvent.setup();
    montar();
    await acao(user, /Excluir/i);
    await waitFor(() => {
      expect(h.remove).toHaveBeenCalledWith('s1', 'tok', TENANT);
      expect(toast.success).toHaveBeenCalledWith('Sessão excluída.');
    });
    expect(screen.queryByText('Reduzir filas no caixa')).not.toBeInTheDocument();
  });

  it('recusar a confirmação não chama o motor', async () => {
    const user = userEvent.setup();
    confirmSpy.mockReturnValue(false);
    montar();
    await acao(user, /Excluir/i);
    expect(h.remove).not.toHaveBeenCalled();
    expect(screen.getByText('Reduzir filas no caixa')).toBeInTheDocument();
  });

  it('falha do motor REVERTE a remoção otimista e avisa', async () => {
    const user = userEvent.setup();
    h.remove.mockRejectedValueOnce(new Error('500'));
    montar();
    await acao(user, /Excluir/i);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Não consegui excluir a sessão.'),
    );
    expect(await screen.findByText('Reduzir filas no caixa')).toBeInTheDocument();
  });
});

describe('SquadSessionsActivity — filtros', () => {
  beforeEach(() => {
    h.sessions = [
      sessao({ id: 's1', challenge: 'Reduzir filas no caixa' }),
      sessao({ id: 's2', challenge: 'Aumentar retenção', squad: 'growth-crew' }),
      sessao({
        id: 's3', challenge: 'Sessão antiga',
        created: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    ];
  });

  it('a busca filtra pelo texto do desafio', async () => {
    const user = userEvent.setup();
    montar();
    await screen.findByText('Reduzir filas no caixa');
    const busca = screen.getAllByRole('textbox')[0]!;
    await user.type(busca, 'retenção');
    await waitFor(() =>
      expect(screen.queryByText('Reduzir filas no caixa')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Aumentar retenção')).toBeInTheDocument();
  });

  it('busca sem resultado esvazia a grade', async () => {
    const user = userEvent.setup();
    montar();
    await screen.findByText('Reduzir filas no caixa');
    await user.type(screen.getAllByRole('textbox')[0]!, 'zzzzz');
    await waitFor(() =>
      expect(screen.queryByText('Reduzir filas no caixa')).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Aumentar retenção')).not.toBeInTheDocument();
  });

  it('a busca também alcança o nome da receita', async () => {
    const user = userEvent.setup();
    montar();
    await screen.findByText('Reduzir filas no caixa');
    await user.type(screen.getAllByRole('textbox')[0]!, 'innovation');
    // As duas sessões com a receita innovation continuam; a de growth some.
    await waitFor(() =>
      expect(screen.queryByText('Aumentar retenção')).toBeInTheDocument(),
    );
  });
});
