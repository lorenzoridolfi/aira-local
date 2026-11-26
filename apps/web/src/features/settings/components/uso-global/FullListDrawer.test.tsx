import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { FullListDrawer } from "./FullListDrawer";

// Os três hooks paginados fazem fetch; aqui interessa o que o drawer FAZ com o
// que eles devolvem — qual lista monta, como formata e quando some o
// "Carregar mais". Os hooks em si são alvo de outra tarefa.
const paginado = vi.hoisted(() => ({
  faturas: vi.fn(),
  auditoria: vi.fn(),
  erros: vi.fn(),
}));

vi.mock("@/features/admin/hooks/use-overdue-invoices", () => ({
  useOverdueInvoicesPaginated: paginado.faturas,
}));
vi.mock("@/features/admin/hooks/use-global-audit", () => ({
  useGlobalAuditEventsPaginated: paginado.auditoria,
}));
vi.mock("@/features/admin/hooks/use-system-errors", () => ({
  useSystemErrorsPaginated: paginado.erros,
}));

function estado(over: Record<string, unknown> = {}) {
  return {
    items: [],
    total: 0,
    loading: false,
    error: null,
    hasMore: false,
    loadMore: vi.fn(),
    ...over,
  };
}

const fatura = {
  id: "inv-1",
  tenant_id: "t1",
  tenant_name: "Banco Itaú",
  amount_brl: 4500,
  due_date: "2026-07-01T00:00:00.000Z",
  days_overdue: 12,
};

const evento = {
  id: "gau-1",
  actor: "Bruno Lima",
  action: "plan_changed" as const,
  tenant_id: "t1",
  tenant_name: "Bradesco",
  created_at: "2026-04-29T09:15:00.000Z",
};

const erro = {
  id: "job-1",
  tenant_id: "t1",
  tenant_name: "Itaú",
  job_type: "persona_generation",
  error_message: "Timeout ao chamar o provedor",
  failed_at: "2026-04-29T09:15:00.000Z",
};

beforeEach(() => {
  paginado.faturas.mockReturnValue(estado());
  paginado.auditoria.mockReturnValue(estado());
  paginado.erros.mockReturnValue(estado());
});

describe("FullListDrawer — abertura", () => {
  it("não renderiza conteúdo quando kind é null", () => {
    render(<FullListDrawer kind={null} onClose={vi.fn()} />);
    expect(screen.queryByText("Pagamento")).not.toBeInTheDocument();
    expect(screen.queryByText("Atividades recentes")).not.toBeInTheDocument();
    expect(screen.queryByText("Erros de sistema")).not.toBeInTheDocument();
  });

  it.each([
    ["cobranca", "Pagamento", "Faturas vencidas e renovações próximas"],
    ["auditoria", "Atividades recentes", "Ações sensíveis em todos os clientes"],
    ["erros", "Erros de sistema", "Falhas recentes em todos os clientes"],
  ] as const)("abre %s com título e descrição próprios", (kind, titulo, descricao) => {
    render(<FullListDrawer kind={kind} onClose={vi.fn()} />);
    expect(screen.getByText(titulo)).toBeInTheDocument();
    expect(screen.getByText(descricao)).toBeInTheDocument();
  });

  it("fechar o diálogo avisa o container", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<FullListDrawer kind="cobranca" onClose={onClose} />);

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("FullListDrawer — lista de cobrança", () => {
  it("mostra cliente, id da fatura, valor em BRL e dias de atraso", () => {
    paginado.faturas.mockReturnValue(estado({ items: [fatura], total: 1 }));
    render(<FullListDrawer kind="cobranca" onClose={vi.fn()} />);

    expect(screen.getByText("Banco Itaú")).toBeInTheDocument();
    expect(screen.getByText("inv-1")).toBeInTheDocument();
    expect(screen.getByText("R$ 4.500")).toBeInTheDocument();
    expect(screen.getByText("12d em atraso")).toBeInTheDocument();
  });

  it("nome vazio não quebra as iniciais do avatar", () => {
    // `"".split(/\s+/)` devolve `[""]`, e `p[0]` é `undefined` — o `?? ''` do
    // helper é o que impede um "undefined" literal aparecer no avatar.
    paginado.faturas.mockReturnValue(
      estado({ items: [{ ...fatura, tenant_name: "" }], total: 1 }),
    );
    render(<FullListDrawer kind="cobranca" onClose={vi.fn()} />);

    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
    expect(screen.getByText("inv-1")).toBeInTheDocument();
  });

  it("exibe o estado de carregamento só enquanto a lista está vazia", () => {
    paginado.faturas.mockReturnValue(estado({ loading: true }));
    const { unmount } = render(<FullListDrawer kind="cobranca" onClose={vi.fn()} />);
    expect(screen.getByText("Carregando…")).toBeInTheDocument();
    unmount();

    // Com itens já em tela, `loading` de uma página seguinte não apaga a lista.
    paginado.faturas.mockReturnValue(estado({ items: [fatura], total: 5, loading: true }));
    render(<FullListDrawer kind="cobranca" onClose={vi.fn()} />);
    expect(screen.queryByText("Carregando…")).not.toBeInTheDocument();
    expect(screen.getByText("Banco Itaú")).toBeInTheDocument();
  });

  it("mostra mensagem própria quando a busca falha", () => {
    paginado.faturas.mockReturnValue(estado({ error: "500" }));
    render(<FullListDrawer kind="cobranca" onClose={vi.fn()} />);
    expect(screen.getByText("Não foi possível carregar as faturas.")).toBeInTheDocument();
  });
});

describe("FullListDrawer — lista de auditoria", () => {
  it("traduz a ação e mostra o cliente na linha", () => {
    paginado.auditoria.mockReturnValue(estado({ items: [evento], total: 1 }));
    render(<FullListDrawer kind="auditoria" onClose={vi.fn()} />);

    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    expect(screen.getByText(/Plano alterado/)).toBeInTheDocument();
    expect(screen.getByText(/Bradesco/)).toBeInTheDocument();
  });

  it("evento sem cliente cai no travessão do detalhe", async () => {
    const user = userEvent.setup();
    paginado.auditoria.mockReturnValue(
      estado({
        items: [{ ...evento, tenant_id: undefined, tenant_name: undefined }],
        total: 1,
      }),
    );
    render(<FullListDrawer kind="auditoria" onClose={vi.fn()} />);

    await user.click(screen.getByText("Bruno Lima"));

    // Sem tenant: "tenant:  —" e SEM o sufixo " (id)".
    const detalhe = screen.getByText(/tenant:\s+—/);
    expect(detalhe).toBeInTheDocument();
    expect(detalhe.textContent).not.toMatch(/tenant:\s+—\s*\(/);
  });

  it("evento com metadados ganha a linha extra no detalhe", async () => {
    const user = userEvent.setup();
    paginado.auditoria.mockReturnValue(
      estado({ items: [{ ...evento, metadata: { from: "starter", to: "pro" } }], total: 1 }),
    );
    render(<FullListDrawer kind="auditoria" onClose={vi.fn()} />);

    await user.click(screen.getByText("Bruno Lima"));

    expect(screen.getByText(/metadata:\s+\{"from":"starter","to":"pro"\}/)).toBeInTheDocument();
  });

  it("evento sem metadados não ganha a linha", async () => {
    const user = userEvent.setup();
    paginado.auditoria.mockReturnValue(estado({ items: [evento], total: 1 }));
    render(<FullListDrawer kind="auditoria" onClose={vi.fn()} />);

    await user.click(screen.getByText("Bruno Lima"));

    expect(screen.queryByText(/metadata:/)).not.toBeInTheDocument();
  });

  it("mostra o carregamento enquanto a lista está vazia", () => {
    paginado.auditoria.mockReturnValue(estado({ loading: true }));
    render(<FullListDrawer kind="auditoria" onClose={vi.fn()} />);
    expect(screen.getByText("Carregando…")).toBeInTheDocument();
  });

  it("mostra mensagem própria quando a busca falha", () => {
    paginado.auditoria.mockReturnValue(estado({ error: "500" }));
    render(<FullListDrawer kind="auditoria" onClose={vi.fn()} />);
    expect(screen.getByText("Não foi possível carregar as atividades.")).toBeInTheDocument();
  });
});

describe("FullListDrawer — lista de erros", () => {
  it("mostra cliente, tipo de job e a mensagem de erro", () => {
    paginado.erros.mockReturnValue(estado({ items: [erro], total: 1 }));
    render(<FullListDrawer kind="erros" onClose={vi.fn()} />);

    expect(screen.getByText("Itaú · persona_generation")).toBeInTheDocument();
    expect(screen.getByText("Timeout ao chamar o provedor")).toBeInTheDocument();
  });

  it("detalha o job ao expandir", async () => {
    const user = userEvent.setup();
    paginado.erros.mockReturnValue(estado({ items: [erro], total: 1 }));
    render(<FullListDrawer kind="erros" onClose={vi.fn()} />);

    await user.click(screen.getByText("Itaú · persona_generation"));

    expect(screen.getByText(/job_id:\s+job-1/)).toBeInTheDocument();
    expect(screen.getByText(/tenant_id:\s+t1/)).toBeInTheDocument();
  });

  it("mostra o carregamento enquanto a lista está vazia", () => {
    paginado.erros.mockReturnValue(estado({ loading: true }));
    render(<FullListDrawer kind="erros" onClose={vi.fn()} />);
    expect(screen.getByText("Carregando…")).toBeInTheDocument();
  });

  it("mostra mensagem própria quando a busca falha", () => {
    paginado.erros.mockReturnValue(estado({ error: "500" }));
    render(<FullListDrawer kind="erros" onClose={vi.fn()} />);
    expect(screen.getByText("Não foi possível carregar os erros.")).toBeInTheDocument();
  });
});

describe("FullListDrawer — paginação incremental", () => {
  it("mostra o contador 'X de Y' e o botão quando há mais páginas", async () => {
    const user = userEvent.setup();
    const loadMore = vi.fn();
    paginado.faturas.mockReturnValue(
      estado({ items: [fatura], total: 30, hasMore: true, loadMore }),
    );
    render(<FullListDrawer kind="cobranca" onClose={vi.fn()} />);

    expect(screen.getByText("1 de 30")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Carregar mais/ }));
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it("esconde o botão quando não há mais páginas", () => {
    paginado.faturas.mockReturnValue(estado({ items: [fatura], total: 1, hasMore: false }));
    render(<FullListDrawer kind="cobranca" onClose={vi.fn()} />);

    expect(screen.getByText("1 de 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Carregar mais/ })).not.toBeInTheDocument();
  });
});
