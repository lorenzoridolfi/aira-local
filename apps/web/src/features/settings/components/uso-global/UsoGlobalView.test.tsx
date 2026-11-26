import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders } from "@/test/providers";
import { UsoGlobalView } from "./UsoGlobalView";
import type { TenantUsageListRow } from "@/features/admin/types/tenant-usage";
import type { Plan } from "@/features/settings/lib/plans-services-storage";

const navigateMock = vi.fn();
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => navigateMock };
});

// A view orquestra: lê query params, pagina, ordena e abre drawers. Todos os
// hooks de dados fazem fetch e são mockados — o que se testa aqui é a
// orquestração, não a busca.
const hooks = vi.hoisted(() => ({
  usage: vi.fn(),
  faturasPreview: vi.fn(),
  auditoriaPreview: vi.fn(),
  errosPreview: vi.fn(),
  faturasPaginado: vi.fn(),
  auditoriaPaginado: vi.fn(),
  errosPaginado: vi.fn(),
}));

vi.mock("@/features/admin/hooks/use-tenants-usage", () => ({
  useTenantsUsage: hooks.usage,
}));
vi.mock("@/features/admin/hooks/use-overdue-invoices", () => ({
  useOverdueInvoices: hooks.faturasPreview,
  useOverdueInvoicesPaginated: hooks.faturasPaginado,
}));
vi.mock("@/features/admin/hooks/use-global-audit", () => ({
  useGlobalAuditEvents: hooks.auditoriaPreview,
  useGlobalAuditEventsPaginated: hooks.auditoriaPaginado,
}));
vi.mock("@/features/admin/hooks/use-system-errors", () => ({
  useSystemErrors: hooks.errosPreview,
  useSystemErrorsPaginated: hooks.errosPaginado,
}));

function makeRow(over: Partial<TenantUsageListRow> = {}): TenantUsageListRow {
  return {
    tenant_id: "t1",
    tenant_name: "Banco Itaú",
    status: "ativo",
    plan_id: "m",
    members_used: 8,
    seats_limit: 10,
    health_score: 90,
    ai_cost_brl: 1200,
    margin_brl: 800,
    ai_tokens_consumed: 1000,
    storage_used_gb: 10,
    storage_limit_gb: 500,
    payment_status: "ok",
    next_renewal_at: null,
    ...over,
  };
}

const plans: Plan[] = [];

/** Último objeto de parâmetros com que `useTenantsUsage` foi chamado. */
function ultimaConsulta() {
  const calls = hooks.usage.mock.calls;
  return calls[calls.length - 1][0];
}

function mockUsage(over: Record<string, unknown> = {}) {
  hooks.usage.mockReturnValue({
    useData: () => ({ data: [makeRow()], total: 1, loading: false, error: null, ...over }),
  });
}

function renderView(rota = "/settings?tab=usage") {
  return renderWithProviders(<UsoGlobalView plans={plans} />, { initialEntries: [rota] });
}

beforeEach(() => {
  navigateMock.mockClear();
  hooks.usage.mockClear();
  mockUsage();
  const vazioPreview = { useData: () => ({ data: [], total: 0, loading: false, error: null }) };
  hooks.faturasPreview.mockReturnValue(vazioPreview);
  hooks.auditoriaPreview.mockReturnValue(vazioPreview);
  hooks.errosPreview.mockReturnValue(vazioPreview);
  const vazioPaginado = {
    items: [],
    total: 0,
    loading: false,
    error: null,
    hasMore: false,
    loadMore: vi.fn(),
  };
  hooks.faturasPaginado.mockReturnValue(vazioPaginado);
  hooks.auditoriaPaginado.mockReturnValue(vazioPaginado);
  hooks.errosPaginado.mockReturnValue(vazioPaginado);
});

describe("UsoGlobalView — estados da tabela", () => {
  it("mostra o carregamento antes dos dados", () => {
    mockUsage({ data: [], total: 0, loading: true });
    renderView();
    expect(screen.getByText("Carregando…")).toBeInTheDocument();
  });

  it("mostra o vazio quando nenhum cliente casa com os filtros", () => {
    mockUsage({ data: [], total: 0 });
    renderView();
    expect(screen.getByText("Nenhum cliente encontrado.")).toBeInTheDocument();
  });

  it("renderiza a tabela com os clientes retornados", () => {
    renderView();
    expect(screen.getByText("Banco Itaú")).toBeInTheDocument();
  });

  it("esconde a paginação quando não há linhas", () => {
    mockUsage({ data: [], total: 0 });
    renderView();
    expect(screen.queryByRole("button", { name: "Próxima" })).not.toBeInTheDocument();
  });
});

describe("UsoGlobalView — filtro vindo da URL", () => {
  it("aplica o status do query param na consulta inicial", () => {
    renderView("/settings?status=trial");
    expect(ultimaConsulta()).toMatchObject({ status: "trial", page: 1 });
  });

  it("ignora status inválido e cai em 'all'", () => {
    renderView("/settings?status=inventado");
    expect(ultimaConsulta()).toMatchObject({ status: "all" });
  });

  it("sem query param nenhum, começa em 'all'", () => {
    renderView("/settings");
    expect(ultimaConsulta()).toMatchObject({ status: "all" });
  });
});

describe("UsoGlobalView — busca e filtros", () => {
  it("digitar na busca chega à consulta e reseta para a página 1", async () => {
    const user = userEvent.setup();
    mockUsage({ total: 50 });
    renderView();

    await user.click(screen.getByRole("button", { name: "Próxima" }));
    expect(ultimaConsulta()).toMatchObject({ page: 2 });

    await user.type(screen.getByPlaceholderText("Buscar cliente"), "ita");

    expect(ultimaConsulta()).toMatchObject({ search: "ita", page: 1 });
  });
});

describe("UsoGlobalView — paginação", () => {
  it("mostra a página atual e o total de páginas", () => {
    mockUsage({ total: 25 });
    renderView();
    // PAGE_SIZE é 10 → 25 itens = 3 páginas.
    expect(screen.getByText("Página 1 de 3")).toBeInTheDocument();
  });

  it("desabilita 'Anterior' na primeira página", () => {
    mockUsage({ total: 25 });
    renderView();
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Próxima" })).toBeEnabled();
  });

  it("avança e volta de página", async () => {
    const user = userEvent.setup();
    mockUsage({ total: 25 });
    renderView();

    await user.click(screen.getByRole("button", { name: "Próxima" }));
    expect(screen.getByText("Página 2 de 3")).toBeInTheDocument();
    expect(ultimaConsulta()).toMatchObject({ page: 2, limit: 10 });

    await user.click(screen.getByRole("button", { name: "Anterior" }));
    expect(screen.getByText("Página 1 de 3")).toBeInTheDocument();
  });

  it("desabilita 'Próxima' na última página", async () => {
    const user = userEvent.setup();
    mockUsage({ total: 15 });
    renderView();

    await user.click(screen.getByRole("button", { name: "Próxima" }));

    expect(screen.getByText("Página 2 de 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Próxima" })).toBeDisabled();
  });

  it("total zero ainda rende uma página, não zero", () => {
    mockUsage({ total: 0, data: [makeRow()] });
    renderView();
    expect(screen.getByText("Página 1 de 1")).toBeInTheDocument();
  });
});

describe("UsoGlobalView — ordenação", () => {
  it("começa por maior custo de IA", () => {
    renderView();
    expect(ultimaConsulta()).toMatchObject({ sort: "ai_cost_brl", dir: "desc" });
  });

  it("clicar na coluna JÁ ordenada inverte a direção", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByText("Custo IA"));
    expect(ultimaConsulta()).toMatchObject({ sort: "ai_cost_brl", dir: "asc" });

    await user.click(screen.getByText("Custo IA"));
    expect(ultimaConsulta()).toMatchObject({ sort: "ai_cost_brl", dir: "desc" });
  });

  it("clicar em outra coluna troca o campo e volta para desc", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByText("Custo IA")); // vira asc
    await user.click(screen.getByText("Health"));

    expect(ultimaConsulta()).toMatchObject({ sort: "health_score", dir: "desc" });
  });

  it("reordenar volta para a página 1", async () => {
    const user = userEvent.setup();
    mockUsage({ total: 50 });
    renderView();

    await user.click(screen.getByRole("button", { name: "Próxima" }));
    expect(ultimaConsulta()).toMatchObject({ page: 2 });

    await user.click(screen.getByText("Margem"));
    expect(ultimaConsulta()).toMatchObject({ page: 1, sort: "margin_brl" });
  });
});

describe("UsoGlobalView — navegação para o cliente", () => {
  it("o atalho da linha abre o drill-in do cliente", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Abrir Banco Itaú" }));

    expect(navigateMock).toHaveBeenCalledWith("/settings/tenant/t1");
  });
});

describe("UsoGlobalView — drawers", () => {
  it("não abre drawer nenhum sem o query param", () => {
    renderView();
    expect(screen.queryByText("Faturas vencidas e renovações próximas")).not.toBeInTheDocument();
  });

  it.each([
    ["cobranca", "Faturas vencidas e renovações próximas"],
    ["auditoria", "Ações sensíveis em todos os clientes"],
    ["erros", "Falhas recentes em todos os clientes"],
  ])("abre o drawer '%s' a partir da URL", (kind, descricao) => {
    renderView(`/settings?drawer=${kind}`);
    expect(screen.getByText(descricao)).toBeInTheDocument();
  });

  it("valor de drawer inválido não abre nada", () => {
    renderView("/settings?drawer=inventado");
    expect(screen.queryByText("Faturas vencidas e renovações próximas")).not.toBeInTheDocument();
  });

  it("'ver tudo' do feed de cobrança abre o drawer", async () => {
    const user = userEvent.setup();
    renderView();

    // O FeedCard inteiro é o gatilho: `role="button"` na raiz, com `onClick`
    // ligado a `onSeeAll`. Não há botão "ver tudo" separado.
    const feed = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes("Pagamento"))!;
    await user.click(feed);

    expect(screen.getByText("Faturas vencidas e renovações próximas")).toBeInTheDocument();
  });
});
