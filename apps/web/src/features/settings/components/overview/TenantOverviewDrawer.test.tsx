import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TenantOverviewDrawer } from "./TenantOverviewDrawer";

/**
 * ⚠️ NOTA SOBRE ESTE ARQUIVO: `TenantOverviewDrawer` é CÓDIGO MORTO — a
 * varredura de imports não achou nenhum arquivo de produção que o importe.
 * Ele está coberto por decisão explícita do usuário (D2 da spec
 * `sonar-web-cobertura-85`: nada é deletado), não porque esteja em uso.
 *
 * A existência deste teste NÃO deve ser lida como evidência de que o
 * componente está ligado a alguma tela.
 */

const hooks = vi.hoisted(() => ({ audit: vi.fn(), jobs: vi.fn() }));
vi.mock("@/features/admin/hooks/use-tenant-overview", () => ({
  useTenantAuditEvents: hooks.audit,
  useTenantFailingJobs: hooks.jobs,
}));

const auditoria = {
  id: "ev-1",
  actor: "Bruno Lima",
  action: "plan_changed",
  created_at: "2026-04-29T09:15:00.000Z",
  metadata: undefined as unknown,
};

const falha = {
  id: "job-1",
  job_type: "persona_generation",
  failed_at: "2026-04-29T09:15:00.000Z",
  error_message: "Timeout ao chamar o provedor",
};

beforeEach(() => {
  hooks.audit.mockReturnValue({ data: [] });
  hooks.jobs.mockReturnValue({ data: [] });
});

describe("TenantOverviewDrawer — abertura", () => {
  it("não renderiza conteúdo quando fechado", () => {
    render(<TenantOverviewDrawer kind={null} onClose={vi.fn()} />);
    expect(screen.queryByText("Atividades recentes")).not.toBeInTheDocument();
    expect(screen.queryByText("Erros recentes")).not.toBeInTheDocument();
  });

  it.each([
    ["tenant-audit", "Atividades recentes", "Ações sensíveis registradas no seu cliente"],
    ["tenant-jobs", "Erros recentes", "Falhas de processamento que afetaram seu cliente"],
  ] as const)("abre %s com título e descrição próprios", (kind, titulo, descricao) => {
    render(<TenantOverviewDrawer kind={kind} onClose={vi.fn()} />);
    expect(screen.getByText(titulo)).toBeInTheDocument();
    expect(screen.getByText(descricao)).toBeInTheDocument();
  });

  it("fechar avisa o container", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<TenantOverviewDrawer kind="tenant-audit" onClose={onClose} />);

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("TenantOverviewDrawer — atividades", () => {
  it("mostra o carregamento enquanto os dados não chegaram", () => {
    hooks.audit.mockReturnValue({ data: null });
    render(<TenantOverviewDrawer kind="tenant-audit" onClose={vi.fn()} />);

    expect(screen.getByText("Carregando…")).toBeInTheDocument();
  });

  it("lista vazia tem mensagem própria, diferente do carregamento", () => {
    render(<TenantOverviewDrawer kind="tenant-audit" onClose={vi.fn()} />);
    expect(screen.getByText("Sem atividade recente.")).toBeInTheDocument();
  });

  it("traduz a ação e mostra o autor", () => {
    hooks.audit.mockReturnValue({ data: [auditoria] });
    render(<TenantOverviewDrawer kind="tenant-audit" onClose={vi.fn()} />);

    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    expect(screen.getByText(/Plano alterado/)).toBeInTheDocument();
  });

  it("evento com metadados ganha a linha extra no detalhe", async () => {
    const user = userEvent.setup();
    hooks.audit.mockReturnValue({
      data: [{ ...auditoria, metadata: { from: "starter", to: "pro" } }],
    });
    render(<TenantOverviewDrawer kind="tenant-audit" onClose={vi.fn()} />);

    await user.click(screen.getByText("Bruno Lima"));

    expect(screen.getByText(/metadata:\s+\{"from":"starter","to":"pro"\}/)).toBeInTheDocument();
  });

  it("evento sem metadados não ganha a linha", async () => {
    const user = userEvent.setup();
    hooks.audit.mockReturnValue({ data: [auditoria] });
    render(<TenantOverviewDrawer kind="tenant-audit" onClose={vi.fn()} />);

    await user.click(screen.getByText("Bruno Lima"));

    expect(screen.queryByText(/metadata:/)).not.toBeInTheDocument();
  });
});

describe("TenantOverviewDrawer — falhas de processamento", () => {
  it("mostra o carregamento enquanto os dados não chegaram", () => {
    hooks.jobs.mockReturnValue({ data: null });
    render(<TenantOverviewDrawer kind="tenant-jobs" onClose={vi.fn()} />);

    expect(screen.getByText("Carregando…")).toBeInTheDocument();
  });

  it("lista vazia tem mensagem própria", () => {
    render(<TenantOverviewDrawer kind="tenant-jobs" onClose={vi.fn()} />);
    expect(screen.getByText("Sem falhas recentes.")).toBeInTheDocument();
  });

  it("mostra o tipo do job e a mensagem de erro", () => {
    hooks.jobs.mockReturnValue({ data: [falha] });
    render(<TenantOverviewDrawer kind="tenant-jobs" onClose={vi.fn()} />);

    expect(screen.getByText("persona_generation")).toBeInTheDocument();
    expect(screen.getByText("Timeout ao chamar o provedor")).toBeInTheDocument();
  });

  it("detalha o job ao expandir", async () => {
    const user = userEvent.setup();
    hooks.jobs.mockReturnValue({ data: [falha] });
    render(<TenantOverviewDrawer kind="tenant-jobs" onClose={vi.fn()} />);

    await user.click(screen.getByText("persona_generation"));

    expect(screen.getByText(/job_id:\s+job-1/)).toBeInTheDocument();
    expect(screen.getByText(/mensagem:\s+Timeout/)).toBeInTheDocument();
  });
});
