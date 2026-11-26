import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OperationsPanel, SectionAccordion } from './OperationsPanel';
import type { AuditEvent, UsageRow } from '@/mocks/tenant-detail-mock-data';

/**
 * ARQUIVO NOVO AO LADO, e não uma reescrita de `OperationsPanel.test.tsx`.
 *
 * Mock de módulo é fixado por ARQUIVO. O teste vizinho amarra
 * `useInternalUsage` a `{ data: [], loading: false, error: null }` e
 * `MembersList` a um `<div />` vazio — o que deixa os ramos de Consumo
 * (carregando/erro/totais) e de Equipe MJV inalcançáveis a partir de lá.
 * Reescrever aquele arquivo colocaria em risco os dois testes que já passam;
 * um terceiro arquivo com mocks próprios cobre o resto sem tocar neles.
 */
const h = vi.hoisted(() => ({
  usage: { data: null as UsageRow[] | null, loading: false, error: null as string | null },
  customerUsage: { data: null as UsageRow[] | null, loading: false, error: null as string | null },
  customerUsageTenantId: null as string | null,
  internalAudit: {
    items: [] as AuditEvent[], loading: false, error: null as string | null,
    hasMore: false, loadMore: vi.fn(),
  },
  customerAudit: {
    items: [] as AuditEvent[], loading: false, error: null as string | null,
    hasMore: false, loadMore: vi.fn(),
  },
  invoices: [] as Array<{
    id: string; period: string; amount_brl: number; due_date: string;
    status: 'paga' | 'pendente' | 'atrasada';
  }>,
}));

vi.mock('@/features/admin/hooks/use-internal-usage', () => ({
  useInternalUsage: () => ({ useData: () => h.usage }),
}));
vi.mock('@/features/admin/hooks/use-customer-usage-history', () => ({
  useCustomerUsageHistory: (tenantId: string) => {
    h.customerUsageTenantId = tenantId;
    return { useData: () => h.customerUsage };
  },
}));
vi.mock('@/features/admin/hooks/use-internal-audit', () => ({
  useInternalAuditPaginated: () => h.internalAudit,
}));
vi.mock('@/features/admin/hooks/use-customer-audit', () => ({
  useCustomerAuditEventsPaginated: () => h.customerAudit,
}));
// `get` e não valor fixo: `MOCK_INVOICES` é lido no render de BillingSection,
// então cada teste precisa poder trocar a lista antes de renderizar.
vi.mock('@/mocks/tenant-detail-mock-data', () => ({
  get MOCK_INVOICES() {
    return h.invoices;
  },
  // O Consumo cai neste exemplo quando o endpoint não responde — fixo aqui, e
  // não vindo do módulo real, para o teste não seguir o seed se ele mudar.
  MOCK_USAGE_ROWS: [
    { month: 'abr/2026', tokens: 1_000, cost_brl: 200, personas: 2, interviews: 1 },
  ],
}));

const usageRow = (over: Partial<UsageRow> = {}): UsageRow =>
  ({ month: '2026-01', tokens: 1000, cost_brl: 25.5, personas: 3, interviews: 2, ...over }) as UsageRow;

const auditEvent = (over: Partial<AuditEvent> = {}): AuditEvent =>
  ({
    id: 'e1', event: 'tenant.updated', severity: 'info', actor: 'ana@mjv.com.br',
    timestamp: '2026-02-03T10:00:00.000Z', ...over,
  }) as AuditEvent;

beforeEach(() => {
  h.usage = { data: null, loading: false, error: null };
  h.internalAudit = { items: [], loading: false, error: null, hasMore: false, loadMore: vi.fn() };
  h.customerAudit = { items: [], loading: false, error: null, hasMore: false, loadMore: vi.fn() };
  h.invoices = [];
});

const abrir = (user: ReturnType<typeof userEvent.setup>, nome: RegExp) =>
  user.click(screen.getByRole('button', { name: nome }));

describe('OperationsPanel — composição das seções', () => {
  it('mostra Consumo e Cobrança por padrão', () => {
    render(<OperationsPanel />);
    expect(screen.getByRole('button', { name: /Consumo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cobrança/i })).toBeInTheDocument();
  });

  it('sem a prop capacity não há seção Capacidade', () => {
    render(<OperationsPanel tenantId="t1" />);
    expect(screen.queryByRole('button', { name: /Capacidade/i })).not.toBeInTheDocument();
  });

  it('capacity entra logo abaixo da Auditoria, antes da Cobrança', () => {
    render(
      <OperationsPanel
        tenantId="t1"
        capacity={<SectionAccordion value="capacidade" title="Capacidade">conteúdo</SectionAccordion>}
      />,
    );
    const titulos = screen.getAllByRole('button').map((b) => b.textContent ?? '');
    const pos = (nome: string) => titulos.findIndex((t) => t.includes(nome));
    expect(pos('Capacidade')).toBe(pos('Auditoria') + 1);
    expect(pos('Cobrança')).toBe(pos('Capacidade') + 1);
  });

  it('hideUsage e hideBilling removem as respectivas seções', () => {
    render(<OperationsPanel hideUsage hideBilling />);
    expect(screen.queryByRole('button', { name: /Consumo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cobrança/i })).not.toBeInTheDocument();
  });

  it('sem tenantId e sem internalAudit, não há seção de Auditoria', () => {
    render(<OperationsPanel />);
    expect(screen.queryByRole('button', { name: /Auditoria/i })).not.toBeInTheDocument();
  });

  it('Equipe MJV aparece com mjvTeam e traz a contagem', () => {
    render(<OperationsPanel tenantId="t1" mjvTeam={{ count: 2, content: <div /> }} />);
    expect(screen.getByRole('button', { name: /Equipe MJV nesse cliente/i })).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('Equipe MJV some quando não há membros', () => {
    render(<OperationsPanel tenantId="t1" mjvTeam={{ count: 0, content: <div /> }} />);
    expect(screen.queryByRole('button', { name: /Equipe MJV/i })).not.toBeInTheDocument();
  });

  it('Equipe MJV some sem mjvTeam', () => {
    render(<OperationsPanel tenantId="t1" />);
    expect(screen.queryByRole('button', { name: /Equipe MJV/i })).not.toBeInTheDocument();
  });

  it('Equipe MJV aberta renderiza o conteúdo recebido', async () => {
    const user = userEvent.setup();
    render(
      <OperationsPanel
        tenantId="t1"
        mjvTeam={{ count: 1, content: <div data-testid="equipe-mjv">lista</div> }}
      />,
    );
    await abrir(user, /Equipe MJV nesse cliente/i);
    expect(await screen.findByTestId('equipe-mjv')).toHaveTextContent('lista');
  });
});

describe('OperationsPanel — Consumo', () => {
  it('carregando mostra a mensagem e mantém o cabeçalho da tabela', async () => {
    const user = userEvent.setup();
    h.usage = { data: null, loading: true, error: null };
    render(<OperationsPanel />);
    await abrir(user, /Consumo/i);
    expect(await screen.findByText(/Carregando consumo/i)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Mês/i })).toBeInTheDocument();
  });

  it('sem rota, a seção cai no exemplo — e diz que é exemplo', async () => {
    const user = userEvent.setup();
    h.usage = { data: null, loading: false, error: 'boom' };
    render(<OperationsPanel />);
    await abrir(user, /Consumo/i);

    // A seção se apresenta cheia em vez de um cabeçalho de tabela com um aviso.
    expect(await screen.findByText('abr/2026')).toBeInTheDocument();
    expect(screen.queryByText(/Não foi possível carregar o consumo/i)).not.toBeInTheDocument();
    // Mas o número não passa por real: é painel de admin, alguém decide olhando.
    expect(screen.getByText(/dados de exemplo/i)).toBeInTheDocument();
  });

  it('sem linhas mostra o estado vazio e nenhum rodapé de total', async () => {
    const user = userEvent.setup();
    h.usage = { data: [], loading: false, error: null };
    render(<OperationsPanel />);
    await abrir(user, /Consumo/i);
    expect(await screen.findByText(/Sem consumo nos últimos 6 meses/i)).toBeInTheDocument();
    expect(screen.queryByText('Total')).not.toBeInTheDocument();
  });

  it('com linhas soma os quatro totais no rodapé', async () => {
    const user = userEvent.setup();
    h.usage = {
      data: [
        usageRow({ month: '2026-01', tokens: 1000, cost_brl: 10, personas: 3, interviews: 2 }),
        usageRow({ month: '2026-02', tokens: 2500, cost_brl: 15.5, personas: 4, interviews: 5 }),
      ],
      loading: false,
      error: null,
    };
    render(<OperationsPanel />);
    await abrir(user, /Consumo/i);
    expect(await screen.findByText('Total')).toBeInTheDocument();
    expect(screen.getByText('3.500')).toBeInTheDocument();
    // 7 personas e 7 entrevistas — um total por coluna.
    expect(screen.getAllByText('7')).toHaveLength(2);
  });
});

describe('OperationsPanel — Cobrança', () => {
  it('sem faturas atrasadas o subtítulo é "Sem atrasos"', () => {
    h.invoices = [
      { id: 'INV-1', period: 'jan/26', amount_brl: 100, due_date: '2026-01-10', status: 'paga' },
    ];
    render(<OperationsPanel />);
    expect(screen.getByText(/Sem atrasos/i)).toBeInTheDocument();
  });

  it('uma fatura atrasada usa o singular', () => {
    h.invoices = [
      { id: 'INV-1', period: 'jan/26', amount_brl: 100, due_date: '2026-01-10', status: 'atrasada' },
    ];
    render(<OperationsPanel />);
    expect(screen.getByText('1 fatura em atraso')).toBeInTheDocument();
  });

  it('duas ou mais faturas atrasadas usam o plural', () => {
    h.invoices = [
      { id: 'INV-1', period: 'jan/26', amount_brl: 100, due_date: '2026-01-10', status: 'atrasada' },
      { id: 'INV-2', period: 'fev/26', amount_brl: 200, due_date: '2026-02-10', status: 'atrasada' },
    ];
    render(<OperationsPanel />);
    expect(screen.getByText('2 faturas em atraso')).toBeInTheDocument();
  });

  // ⚠️ LIMITE DECLARADO: a seção Cobrança é `disabled` (o drill-in não existe no
  // MVP), e o Radix Accordion não monta o conteúdo de um item desabilitado. A
  // tabela de faturas e o `invoiceBadge` são, portanto, INALCANÇÁVEIS pela UI.
  // Chegar neles exigiria mudar o produto (remover o `disabled`) — fora do
  // escopo de uma spec de cobertura. É decisão medida, não esquecimento.
  it('a seção Cobrança não abre: o accordion está desabilitado no MVP', async () => {
    const user = userEvent.setup();
    h.invoices = [
      { id: 'INV-1', period: 'jan/26', amount_brl: 100, due_date: '2026-01-10', status: 'paga' },
    ];
    render(<OperationsPanel />);
    await abrir(user, /Cobrança/i);
    expect(screen.queryByText('INV-1')).not.toBeInTheDocument();
  });
});

describe('OperationsPanel — Auditoria do cliente', () => {
  it('carregando mostra a mensagem', async () => {
    const user = userEvent.setup();
    h.customerAudit = { ...h.customerAudit, loading: true };
    render(<OperationsPanel tenantId="t1" />);
    await abrir(user, /Auditoria/i);
    expect(await screen.findByText(/Carregando/i)).toBeInTheDocument();
  });

  it('erro mostra a mensagem de falha', async () => {
    const user = userEvent.setup();
    h.customerAudit = { ...h.customerAudit, error: 'boom' };
    render(<OperationsPanel tenantId="t1" />);
    await abrir(user, /Auditoria/i);
    expect(await screen.findByText(/Erro ao carregar auditoria/i)).toBeInTheDocument();
  });

  it('lista os eventos com ator e detalhe', async () => {
    const user = userEvent.setup();
    h.customerAudit = {
      ...h.customerAudit,
      items: [
        auditEvent({ id: 'e1', event: 'tenant.updated', detail: 'nome alterado' }),
        auditEvent({ id: 'e2', event: 'member.removed', severity: 'warning' }),
      ],
    };
    render(<OperationsPanel tenantId="t1" />);
    await abrir(user, /Auditoria/i);
    expect(await screen.findByText('tenant.updated')).toBeInTheDocument();
    expect(screen.getByText('member.removed')).toBeInTheDocument();
    expect(screen.getByText(/nome alterado/)).toBeInTheDocument();
  });
});

describe('OperationsPanel — Auditoria interna MJV', () => {
  it('carregando sem itens mostra a mensagem', async () => {
    const user = userEvent.setup();
    h.internalAudit = { ...h.internalAudit, loading: true };
    render(<OperationsPanel internalAudit />);
    await abrir(user, /Auditoria/i);
    expect(await screen.findByText(/Carregando/i)).toBeInTheDocument();
  });

  it('erro mostra a mensagem de falha', async () => {
    const user = userEvent.setup();
    h.internalAudit = { ...h.internalAudit, error: 'boom' };
    render(<OperationsPanel internalAudit />);
    await abrir(user, /Auditoria/i);
    expect(await screen.findByText(/Erro ao carregar auditoria/i)).toBeInTheDocument();
  });

  it('sem eventos mostra o estado vazio', async () => {
    const user = userEvent.setup();
    render(<OperationsPanel internalAudit />);
    await abrir(user, /Auditoria/i);
    expect(await screen.findByText(/Nenhum evento de auditoria registrado/i)).toBeInTheDocument();
  });

  it('lista os eventos, incluindo o papel do ator e as três severidades', async () => {
    const user = userEvent.setup();
    h.internalAudit = {
      ...h.internalAudit,
      items: [
        auditEvent({ id: 'e1', event: 'login.failed', severity: 'critical', actorRole: 'mjv-admin' }),
        auditEvent({ id: 'e2', event: 'role.changed', severity: 'warning', detail: 'admin→member' }),
        auditEvent({ id: 'e3', event: 'tenant.viewed', severity: 'info' }),
      ] as AuditEvent[],
    };
    render(<OperationsPanel internalAudit />);
    await abrir(user, /Auditoria/i);
    expect(await screen.findByText('login.failed')).toBeInTheDocument();
    expect(screen.getByText('role.changed')).toBeInTheDocument();
    expect(screen.getByText('tenant.viewed')).toBeInTheDocument();
    expect(screen.getByText('mjv-admin')).toBeInTheDocument();
  });
});

describe('OperationsPanel — infinite scroll da auditoria', () => {
  // Este bloco declara o próprio IntersectionObserver: o stub global de
  // `src/test/setup.ts` nunca dispara o callback, de propósito. Aqui ele
  // dispara no `observe()`, que é o que exercita o `loadMore`.
  let original: typeof IntersectionObserver;

  beforeEach(() => {
    original = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {
      constructor(private readonly cb: IntersectionObserverCallback) {}
      observe() {
        this.cb(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver;
  });

  afterEach(() => {
    globalThis.IntersectionObserver = original;
  });

  // ⚠️ COMPORTAMENTO CARACTERIZADO, não desejado. O efeito que instala o
  // observer tem deps `[hasMore, loadMore]` e lê `sentinelRef.current`, mas o
  // sentinel só existe DEPOIS que o AccordionContent monta — e abrir o
  // accordion não muda nenhuma das deps. Com um `loadMore` de identidade
  // estável e `hasMore` constante, o observer NUNCA se prende, e o infinite
  // scroll não engata. Em produção isso passa despercebido porque o hook real
  // devolve um `loadMore` novo a cada render; o teste abaixo prova a
  // dependência dessa coincidência, e o seguinte prova o efeito quando ela
  // ocorre. Não corrigido aqui: esta spec cobre comportamento, não o altera.
  it('o observer NÃO se prende ao abrir o accordion se as deps não mudarem', async () => {
    const user = userEvent.setup();
    const loadMore = vi.fn();
    h.internalAudit = { items: [auditEvent()], loading: false, error: null, hasMore: true, loadMore };
    render(<OperationsPanel internalAudit />);
    await abrir(user, /Auditoria/i);
    expect(loadMore).not.toHaveBeenCalled();
  });

  it('quando as deps mudam com o sentinel montado, o observer chama loadMore', async () => {
    const user = userEvent.setup();
    const loadMore = vi.fn();
    h.internalAudit = { items: [auditEvent()], loading: false, error: null, hasMore: false, loadMore };
    const { rerender } = render(<OperationsPanel internalAudit />);
    await abrir(user, /Auditoria/i);
    // Sentinel já montado; agora `hasMore` vira true e o efeito re-roda.
    h.internalAudit = { ...h.internalAudit, hasMore: true };
    rerender(<OperationsPanel internalAudit />);
    await waitFor(() => expect(loadMore).toHaveBeenCalled());
  });

  it('sem mais páginas, o observer não é instalado nem com o sentinel montado', async () => {
    const user = userEvent.setup();
    const loadMore = vi.fn();
    h.customerAudit = { items: [auditEvent()], loading: false, error: null, hasMore: false, loadMore };
    const { rerender } = render(<OperationsPanel tenantId="t1" />);
    await abrir(user, /Auditoria/i);
    h.customerAudit = { ...h.customerAudit, loadMore: vi.fn(loadMore) };
    rerender(<OperationsPanel tenantId="t1" />);
    expect(loadMore).not.toHaveBeenCalled();
  });
});

describe('OperationsPanel — Consumo do cliente (drill-in)', () => {
  beforeEach(() => {
    h.customerUsage = { data: null, loading: false, error: null };
    h.customerUsageTenantId = null;
  });

  it('com tenantId busca o consumo DESSE cliente e mostra as linhas reais', async () => {
    h.customerUsage = {
      data: [usageRow({ month: 'nov/2026', tokens: 1_035_966, cost_brl: 24.24, personas: 4, interviews: 2 })],
      loading: false,
      error: null,
    };
    const user = userEvent.setup();
    render(<OperationsPanel tenantId="tenant-42" hideBilling />);
    expect(h.customerUsageTenantId).toBe('tenant-42');
    // Sem o aviso de exemplo: o subtítulo é o do dado real.
    expect(screen.getByText('Últimos 6 meses')).toBeInTheDocument();
    await user.click(screen.getByText('Consumo'));
    expect(await screen.findByText('nov/2026')).toBeInTheDocument();
    expect(screen.getAllByText('1.035.966').length).toBeGreaterThan(0);
  });

  it('erro do cliente aparece como erro, nunca como dados de exemplo', async () => {
    h.customerUsage = { data: null, loading: false, error: 'falhou' };
    const user = userEvent.setup();
    render(<OperationsPanel tenantId="tenant-42" hideBilling />);
    expect(screen.queryByText(/dados de exemplo/)).not.toBeInTheDocument();
    await user.click(screen.getByText('Consumo'));
    expect(await screen.findByText('Não foi possível carregar o consumo.')).toBeInTheDocument();
    expect(screen.queryByText('abr/2026')).not.toBeInTheDocument();
  });

  it('tela Internos (sem tenantId) segue no consumo interno', () => {
    render(<OperationsPanel hideBilling internalAudit />);
    expect(h.customerUsageTenantId).toBeNull();
  });
});
