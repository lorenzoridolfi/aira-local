import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { WorkspacesView } from "./WorkspacesView";
import type { Workspace } from "../types";

const navigateMock = vi.fn();
vi.mock("react-router", () => ({ useNavigate: () => navigateMock }));

const hook = vi.hoisted(() => ({
  workspaces: [] as unknown[],
  loading: false,
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("../hooks/use-workspaces", () => ({ useWorkspaces: () => hook }));

/**
 * Escopo de cliente (MTFG-08). Os dois objetos são FIXOS: o dublê precisa
 * devolver a mesma referência entre renders, senão qualquer consumidor que
 * ponha o escopo em deps de efeito rebusca em laço.
 */
const tenant = vi.hoisted(() => ({
  deferred: false,
  comCliente: {
    deferred: false,
    customerHeaders: { "x-customer-id": "c1" } as Record<string, string> | undefined,
    scopeKey: "c1",
  },
  semCliente: {
    deferred: true,
    customerHeaders: undefined as Record<string, string> | undefined,
    scopeKey: "",
  },
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: tenant.deferred ? null : "c1" }),
  useTenantScope: () => (tenant.deferred ? tenant.semCliente : tenant.comCliente),
}));

/**
 * Os filhos viram sondas: `WorkspacesView` não desenha card nem modal — ela
 * filtra, decide o que mostrar e liga os handlers. É isso que está sob teste.
 */
vi.mock("./WorkspaceCard", () => ({
  WorkspaceCard: ({
    workspace,
    onClick,
    onEdit,
    onDelete,
    timeAgo,
  }: Record<string, never> & {
    workspace: Workspace;
    onClick: () => void;
    onEdit: () => void;
    onDelete: () => void;
    timeAgo: string;
  }) => (
    <div data-testid={`card-${workspace.id}`}>
      <span>{workspace.name}</span>
      <span data-testid={`quando-${workspace.id}`}>{timeAgo}</span>
      <button type="button" onClick={onClick}>{`abrir-${workspace.id}`}</button>
      <button type="button" onClick={onEdit}>{`editar-${workspace.id}`}</button>
      <button type="button" onClick={onDelete}>{`excluir-${workspace.id}`}</button>
    </div>
  ),
}));

vi.mock("./CreateNewCard", () => ({
  CreateNewCard: ({ onOpen }: { onOpen: () => void }) => (
    <button type="button" onClick={onOpen}>
      criar-novo
    </button>
  ),
}));

const modais = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("./CreateWorkspaceModal", () => ({
  CreateWorkspaceModal: (p: Record<string, unknown>) => {
    modais.props.push(p);
    return p.open ? <div data-testid="modal-aberto" /> : null;
  },
}));

const espaco = (over: Partial<Workspace> = {}): Workspace =>
  ({
    id: "w-1",
    name: "Pesquisa",
    challenge: "Desafio",
    description: "Descrição",
    icon: "Box",
    color: "#fff",
    rag_status: "empty",
    artifact_ids: [],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-03-15T00:00:00.000Z",
    ...over,
  }) as Workspace;

beforeEach(() => {
  navigateMock.mockClear();
  modais.props = [];
  tenant.deferred = false;
  hook.workspaces = [espaco()];
  hook.loading = false;
  hook.create.mockReset();
  hook.update.mockReset().mockResolvedValue(undefined);
  hook.remove.mockReset();
});

/** Props do modal de criação (o primeiro dos dois montados). */
const modalCriacao = () => modais.props.filter((_, i) => i % 2 === 0).pop()!;
/** Props do modal de edição (o segundo). */
const modalEdicao = () => modais.props.filter((_, i) => i % 2 === 1).pop()!;

describe("WorkspacesView — carga", () => {
  it("mostra esqueletos enquanto carrega, sem cards", () => {
    hook.loading = true;
    const { container } = render(<WorkspacesView />);

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(screen.queryByTestId("card-w-1")).not.toBeInTheDocument();
  });

  it("carregando não mostra o vazio — seria contradizer o esqueleto", () => {
    hook.loading = true;
    hook.workspaces = [];
    render(<WorkspacesView />);

    expect(screen.queryByText("Nenhum espaço encontrado")).not.toBeInTheDocument();
  });

  it("pronto, mostra um card por espaço mais o de criar", () => {
    render(<WorkspacesView />);

    expect(screen.getByTestId("card-w-1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "criar-novo" })).toBeInTheDocument();
  });

  it("formata a data de atualização em pt-BR", () => {
    render(<WorkspacesView />);
    // ⚠️ `toLocaleDateString` converte para o fuso LOCAL: a meia-noite UTC de
    // 15/03 é 14/03 em UTC-3. Fixar a string do dia tornaria o teste
    // dependente do fuso da máquina; comparamos com o mesmo cálculo.
    const esperado = new Date("2026-03-15T00:00:00.000Z").toLocaleDateString("pt-BR");
    expect(screen.getByTestId("quando-w-1")).toHaveTextContent(esperado);
    expect(esperado).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });
});

describe("WorkspacesView — cliente pendente (MTFG-08)", () => {
  it("mjv-admin sem cliente vê o convite a escolher, não o vazio de 'nenhum espaço'", () => {
    tenant.deferred = true;
    hook.workspaces = [];
    render(<WorkspacesView />);

    expect(screen.getByText("Escolha um cliente para ver espaços")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum espaço encontrado")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "criar-novo" })).not.toBeInTheDocument();
  });

  it("o ramo do cliente pendente precede o carregando: nada de esqueleto", () => {
    // Com o gate ligado a busca nem sai — o esqueleto prometeria uma carga
    // que não existe.
    tenant.deferred = true;
    hook.loading = true;
    const { container } = render(<WorkspacesView />);

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(0);
    expect(screen.getByText("Escolha um cliente para ver espaços")).toBeInTheDocument();
  });

  it("com cliente escolhido a lista volta ao normal", () => {
    render(<WorkspacesView />);

    expect(screen.queryByText("Escolha um cliente para ver espaços")).not.toBeInTheDocument();
    expect(screen.getByTestId("card-w-1")).toBeInTheDocument();
  });
});

describe("WorkspacesView — busca", () => {
  beforeEach(() => {
    hook.workspaces = [
      espaco({ id: "w-1", name: "Pesquisa Quali", challenge: "c1", description: "d1" }),
      espaco({ id: "w-2", name: "Outro", challenge: "Inovação", description: "d2" }),
      espaco({ id: "w-3", name: "Terceiro", challenge: "c3", description: "Relatório anual" }),
    ];
  });

  it("filtra por nome", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.type(screen.getByPlaceholderText("Buscar..."), "quali");

    expect(screen.getByTestId("card-w-1")).toBeInTheDocument();
    expect(screen.queryByTestId("card-w-2")).not.toBeInTheDocument();
  });

  it("filtra também por desafio", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.type(screen.getByPlaceholderText("Buscar..."), "inova");

    expect(screen.getByTestId("card-w-2")).toBeInTheDocument();
    expect(screen.queryByTestId("card-w-1")).not.toBeInTheDocument();
  });

  it("filtra também por descrição", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.type(screen.getByPlaceholderText("Buscar..."), "relatório");

    expect(screen.getByTestId("card-w-3")).toBeInTheDocument();
  });

  it("a busca ignora maiúsculas", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.type(screen.getByPlaceholderText("Buscar..."), "PESQUISA");

    expect(screen.getByTestId("card-w-1")).toBeInTheDocument();
  });

  it("busca sem resultado explica o que foi procurado", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.type(screen.getByPlaceholderText("Buscar..."), "inexistente");

    expect(screen.getByText("Nenhum espaço encontrado")).toBeInTheDocument();
    expect(screen.getByText('Não há resultados para "inexistente"')).toBeInTheDocument();
  });

  it("sem nenhum espaço, o convite é outro", () => {
    hook.workspaces = [];
    render(<WorkspacesView />);

    expect(screen.getByText("Crie um novo espaço para começar")).toBeInTheDocument();
  });

  it("o botão de limpar só aparece com busca ativa", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);
    expect(screen.queryByRole("button", { name: /Limpar/ })).not.toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("Buscar..."), "x");

    expect(screen.getByRole("button", { name: /Limpar/ })).toBeInTheDocument();
  });

  it("limpar devolve a lista inteira", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);
    await user.type(screen.getByPlaceholderText("Buscar..."), "quali");
    expect(screen.queryByTestId("card-w-2")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Limpar/ }));

    expect(screen.getByTestId("card-w-2")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Buscar...")).toHaveValue("");
  });
});

describe("WorkspacesView — ações do card", () => {
  it("abrir navega para o espaço", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.click(screen.getByRole("button", { name: "abrir-w-1" }));

    expect(navigateMock).toHaveBeenCalledWith("/workspaces/w-1");
  });

  it("excluir delega ao hook", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.click(screen.getByRole("button", { name: "excluir-w-1" }));

    expect(hook.remove).toHaveBeenCalledWith("w-1");
  });
});

describe("WorkspacesView — modais", () => {
  it("o card de criar abre o modal de criação", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);
    expect(screen.queryByTestId("modal-aberto")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "criar-novo" }));

    expect(screen.getByTestId("modal-aberto")).toBeInTheDocument();
    expect(modalCriacao().open).toBe(true);
  });

  it("editar abre o modal já com o espaço", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);

    await user.click(screen.getByRole("button", { name: "editar-w-1" }));

    expect(modalEdicao()).toMatchObject({ open: true });
    expect((modalEdicao().workspace as Workspace).id).toBe("w-1");
  });

  it("salvar a edição completa os campos ausentes com os atuais", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);
    await user.click(screen.getByRole("button", { name: "editar-w-1" }));

    await (modalEdicao().onUpdate as (i: unknown) => Promise<void>)({ name: "Renomeado" });

    // O patch parcial não pode apagar ícone e cor: cada ausência cai no valor
    // corrente do espaço.
    expect(hook.update).toHaveBeenCalledWith("w-1", {
      name: "Renomeado",
      icon: "Box",
      color: "#fff",
      context: null,
    });
  });

  it("instruções personalizadas viram o contexto enviado", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);
    await user.click(screen.getByRole("button", { name: "editar-w-1" }));

    await (modalEdicao().onUpdate as (i: unknown) => Promise<void>)({
      custom_instructions: "Responda em PT-BR",
    });

    expect(hook.update).toHaveBeenCalledWith(
      "w-1",
      expect.objectContaining({ context: "Responda em PT-BR" }),
    );
  });

  it("fechar o modal de edição limpa a seleção", async () => {
    const user = userEvent.setup();
    render(<WorkspacesView />);
    await user.click(screen.getByRole("button", { name: "editar-w-1" }));

    // `act`: fechar é `setState` fora de evento do React — sem o flush a sonda
    // segue lendo as props do render anterior.
    await act(async () => {
      (modalEdicao().onOpenChange as (o: boolean) => void)(false);
    });

    expect(modalEdicao().open).toBe(false);
  });
});
