import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MembersList } from "./MembersList";
import type { Member } from "../types";
import type { Tenant } from "@/features/tenants/types";

/**
 * Segundo arquivo de teste do `MembersList`, deliberadamente separado de
 * `MembersList.test.tsx`.
 *
 * Motivo: aquele arquivo fixa `useTenants: () => ({ tenants: [] })` e
 * `confirm: () => true` no escopo do MÓDULO, o que torna inalcançáveis a coluna
 * "Clientes" (dropdown de escopo) e o caminho de cancelamento da remoção.
 * Mexer naqueles mocks alteraria o ambiente dos 26 testes que já passam; um
 * arquivo novo com mocks próprios cobre o que falta sem tocar no que funciona.
 */

const navigateMock = vi.fn();
vi.mock("react-router", () => ({ useNavigate: () => navigateMock }));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ user: { email: "viewer@x.com", appRole: "mjv-admin" } }),
}));

const tenantsMock = vi.hoisted(() => vi.fn());
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: tenantsMock,
}));

// Diferente do outro arquivo: aqui o confirm é configurável, para exercitar
// também a desistência do usuário.
const confirmMock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-confirm", () => ({ useConfirm: () => confirmMock }));

const toastMock = vi.hoisted(() => {
  const fn = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() });
  return fn;
});
vi.mock("sonner", () => ({ toast: toastMock }));

vi.mock("./member-accordion/MemberAuditPanel", () => ({ MemberAuditPanel: () => null }));
vi.mock("./member-accordion/FeatureToggleMatrix", () => ({ FeatureToggleMatrix: () => null }));
vi.mock("./member-accordion/TenantAssignmentsPanel", async (importOriginal) => {
  // `summarizeScope` real: é ele que produz o rótulo do dropdown de escopo, que
  // é justamente o que estes testes verificam.
  const real = await importOriginal<typeof import("./member-accordion/TenantAssignmentsPanel")>();
  return { ...real, TenantAssignmentsPanel: () => null };
});

const tenant = (over: Partial<Tenant>): Tenant => ({
  id: "t",
  name: "Acme",
  slug: "acme",
  status: "ativo",
  member_count: 1,
  workspace_count: 0,
  seats_limit: 10,
  created_at: "2026-01-01T00:00:00.000Z",
  ...over,
});

const TENANTS = [
  tenant({ id: "tenant-itau", name: "Itaú" }),
  tenant({ id: "tenant-vibra", name: "Vibra" }),
  tenant({ id: "tenant-bradesco", name: "Bradesco" }),
];

const member = (over: Partial<Member>): Member => ({
  id: "x",
  full_name: "X",
  email: "x@x.com",
  role: "customer-member",
  status: "active",
  ...over,
});

/**
 * ⚠️ O componente renderiza DOIS layouts simultâneos: `<ul className="md:hidden">`
 * para mobile e `<div className="hidden md:block">` com a `<table>` para desktop.
 * Ambos estão no DOM sob jsdom (a distinção é só CSS), então TODA consulta por
 * nome de membro casa duas vezes. Escopar à tabela é obrigatório.
 */
function tabela() {
  return screen.getByRole("table");
}

function linhaDe(nome: string): HTMLElement {
  return within(tabela()).getByText(nome).closest("tr")!;
}

const TODAS_ACOES = {
  canInvite: true,
  canChangeRole: true,
  canRemove: true,
  canDeactivate: true,
};

beforeEach(() => {
  navigateMock.mockClear();
  confirmMock.mockReset().mockResolvedValue(true);
  toastMock.mockClear();
  toastMock.success.mockClear();
  tenantsMock.mockReturnValue({ tenants: TENANTS });
});

/* ── Coluna "Clientes" (source mjv-team sem members prop) ─────────────────── */

describe("MembersList — coluna Clientes do drill-in MJV", () => {
  function renderMjv() {
    return render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);
  }

  it("mjv-admin mostra 'todos' como texto, sem dropdown", () => {
    renderMjv();
    const linha = linhaDe("Bruno Lima");
    expect(within(linha).getByText("todos")).toBeInTheDocument();
    expect(within(linha).queryByRole("button", { name: /Itaú|Vibra|nenhum/ })).not.toBeInTheDocument();
  });

  it("mjv-member com escopo resume os clientes no gatilho", () => {
    renderMjv();
    const linha = linhaDe("Carla Pereira");
    expect(within(linha).getByText("Itaú, Vibra")).toBeInTheDocument();
  });

  it("mjv-member sem escopo mostra 'nenhum'", () => {
    renderMjv();
    const linha = linhaDe("Elisa Almeida");
    expect(within(linha).getByText("nenhum")).toBeInTheDocument();
  });

  it("marcar um cliente amplia o escopo do membro", async () => {
    const user = userEvent.setup();
    renderMjv();

    const linha = linhaDe("Diego Santos");
    await user.click(within(linha).getByText("Bradesco"));
    await user.click(screen.getByRole("menuitem", { name: "Itaú" }));

    expect(within(linha).getByText("Bradesco, Itaú")).toBeInTheDocument();
  });

  it("desmarcar um cliente reduz o escopo", async () => {
    const user = userEvent.setup();
    renderMjv();

    const linha = linhaDe("Carla Pereira");
    await user.click(within(linha).getByText("Itaú, Vibra"));
    await user.click(screen.getByRole("menuitem", { name: "Itaú" }));

    expect(within(linha).getByText("Vibra")).toBeInTheDocument();
  });

  it("'Selecionar todos' marca tudo e, no segundo clique, limpa", async () => {
    const user = userEvent.setup();
    renderMjv();

    const linha = linhaDe("Elisa Almeida");
    await user.click(within(linha).getByText("nenhum"));
    await user.click(screen.getByRole("menuitem", { name: /Selecionar todos/ }));
    expect(within(linha).getByText("todos")).toBeInTheDocument();

    // ⚠️ O item usa `e.preventDefault()` no `onSelect`, então o menu do Radix
    // FICA ABERTO após o clique. Sem fechá-lo, o overlay aplica
    // `pointer-events: none` no resto da página e o segundo clique no gatilho
    // falha com "element has pointer-events: none".
    await user.keyboard("{Escape}");

    await user.click(within(linha).getByText("todos"));
    await user.click(screen.getByRole("menuitem", { name: /Selecionar todos/ }));
    expect(within(linha).getByText("nenhum")).toBeInTheDocument();
  });

  it("membro inativo não pode ter o escopo editado", () => {
    renderMjv();
    const linha = linhaDe("Paula Andrade");
    expect(within(linha).getByText("nenhum").closest("button")).toBeDisabled();
  });

  it("sem clientes cadastrados, o dropdown avisa em vez de listar vazio", async () => {
    const user = userEvent.setup();
    tenantsMock.mockReturnValue({ tenants: [] });
    renderMjv();

    const linha = linhaDe("Elisa Almeida");
    await user.click(within(linha).getByText("nenhum"));

    expect(screen.getByRole("menuitem", { name: "Nenhum cliente cadastrado." })).toBeInTheDocument();
  });
});

/* ── Último acesso ────────────────────────────────────────────────────────── */

describe("MembersList — colunas último acesso e status", () => {
  // ⚠️ Estes casos mudaram em 16/09/2026. Antes, a coluna "último acesso"
  // carregava DOIS badges de estado no lugar da data — e o segundo deles,
  // "convite pendente", nunca podia estar certo: desde a D-CLA-01 quem tem
  // convite pendente não tem linha em `users` e não aparece nesta lista.
  // Estado agora tem coluna própria; a data voltou a ser só data.
  it("inativo aparece na coluna status SEM apagar a data", () => {
    render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);
    const linha = linhaDe("Paula Andrade");
    // Paula tem last_access_at preenchido E está inativa. O badge antigo
    // substituía a data — o histórico dela sumia da tela.
    expect(within(linha).getByText("inativo")).toBeInTheDocument();
    // Paula acessou em 20/02/2026 (mock `MOCK_MJV_TEAM`). A data que o badge
    // antigo apagava continua na coluna ao lado.
    expect(within(linha).getByText("20 de fev. de 2026")).toBeInTheDocument();
  });

  it("sem último acesso: data vira '—' e status vira 'nunca acessou'", () => {
    render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);
    const linha = linhaDe("Elisa Almeida");
    expect(within(linha).getByText("—")).toBeInTheDocument();
    expect(within(linha).getByText("nunca acessou")).toBeInTheDocument();
  });

  it("'convite pendente' NÃO existe mais na lista de usuários", () => {
    render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);
    expect(screen.queryByText("convite pendente")).not.toBeInTheDocument();
  });

  it("com acesso e ativo, o status é 'ativo'", () => {
    render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);
    expect(within(linhaDe("Bruno Lima")).getByText("ativo")).toBeInTheDocument();
  });

  it("com acesso, mostra a data formatada", () => {
    render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);
    const linha = linhaDe("Bruno Lima");
    // `LAST_ACCESS_FMT` usa `month: "short"` — o formato é "11 de mai. de 2026",
    // não "11/05/2026". Presumir dd/mm/aaaa é o erro fácil aqui.
    expect(within(linha).getByText("11 de mai. de 2026")).toBeInTheDocument();
  });
});

/* ── Busca ────────────────────────────────────────────────────────────────── */

describe("MembersList — busca", () => {
  it("filtra por nome", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={[
          member({ id: "1", full_name: "Ana Silva", email: "ana@x.com" }),
          member({ id: "2", full_name: "Bruno Costa", email: "bruno@x.com" }),
        ]}
      />,
    );

    await user.type(screen.getByLabelText("Buscar usuário"), "ana");

    expect(within(tabela()).getByText("Ana Silva")).toBeInTheDocument();
    expect(within(tabela()).queryByText("Bruno Costa")).not.toBeInTheDocument();
  });

  it("filtra por e-mail", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={[
          member({ id: "1", full_name: "Ana Silva", email: "ana@empresa.com" }),
          member({ id: "2", full_name: "Bruno Costa", email: "bruno@outra.com" }),
        ]}
      />,
    );

    await user.type(screen.getByLabelText("Buscar usuário"), "outra.com");

    expect(within(tabela()).getByText("Bruno Costa")).toBeInTheDocument();
    expect(within(tabela()).queryByText("Ana Silva")).not.toBeInTheDocument();
  });

  it("no drill-in MJV, a busca alcança o resumo de clientes", async () => {
    const user = userEvent.setup();
    render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);

    await user.type(screen.getByLabelText("Buscar usuário"), "vibra");

    // Carla tem 'tenant-vibra' no escopo; Diego não.
    expect(within(tabela()).getByText("Carla Pereira")).toBeInTheDocument();
    expect(within(tabela()).queryByText("Diego Santos")).not.toBeInTheDocument();
  });

  it("busca vazia devolve a lista inteira", async () => {
    const user = userEvent.setup();
    render(<MembersList source="mjv-team" actions={TODAS_ACOES} />);

    const campo = screen.getByLabelText("Buscar usuário");
    await user.type(campo, "carla");
    expect(within(tabela()).queryByText("Diego Santos")).not.toBeInTheDocument();

    await user.clear(campo);
    expect(within(tabela()).getByText("Diego Santos")).toBeInTheDocument();
  });
});

/* ── Remoção ──────────────────────────────────────────────────────────────── */

describe("MembersList — remoção", () => {
  function renderComMembros(onRemove?: (id: string) => Promise<void>) {
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        onRemove={onRemove}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bruno Costa" }),
        ]}
      />,
    );
  }

  async function abrirMenu(user: ReturnType<typeof userEvent.setup>, nome: string) {
    await user.click(within(linhaDe(nome)).getByRole("button", { name: "Mais ações" }));
  }

  it("pede confirmação nomeando quem será removido", async () => {
    const user = userEvent.setup();
    renderComMembros();

    await abrirMenu(user, "Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Remover/ }));

    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Remover membro?",
        description: expect.stringContaining("Bruno Costa"),
        tone: "destructive",
      }),
    );
  });

  it("cancelar mantém o membro na lista", async () => {
    const user = userEvent.setup();
    confirmMock.mockResolvedValue(false);
    const onRemove = vi.fn(async () => {});
    renderComMembros(onRemove);

    await abrirMenu(user, "Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Remover/ }));

    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(within(tabela()).getByText("Bruno Costa")).toBeInTheDocument();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("confirmar remove da lista e persiste", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn(async () => {});
    renderComMembros(onRemove);

    await abrirMenu(user, "Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Remover/ }));

    await waitFor(() => expect(within(tabela()).queryByText("Bruno Costa")).not.toBeInTheDocument());
    expect(onRemove).toHaveBeenCalledWith("2");
  });

  it("falha ao persistir restaura o membro removido", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn().mockRejectedValue(new Error("500"));
    renderComMembros(onRemove);

    await abrirMenu(user, "Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Remover/ }));

    // Remoção otimista some primeiro e volta quando a promessa rejeita.
    await waitFor(() => expect(within(tabela()).getByText("Bruno Costa")).toBeInTheDocument());
  });
});

/* ── Ativar / desativar ───────────────────────────────────────────────────── */

describe("MembersList — ativar e desativar", () => {
  function renderPar(props: Partial<Parameters<typeof MembersList>[0]> = {}) {
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bruno Costa" }),
          member({ id: "3", full_name: "Carlos Dias", status: "inactive" }),
        ]}
        {...props}
      />,
    );
  }

  async function abrirMenu(user: ReturnType<typeof userEvent.setup>, nome: string) {
    await user.click(within(linhaDe(nome)).getByRole("button", { name: "Mais ações" }));
  }

  it("desativar avisa com toast e oferece desfazer", async () => {
    const user = userEvent.setup();
    const onDeactivate = vi.fn(async () => {});
    renderPar({ onDeactivate });

    await abrirMenu(user, "Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Desativar usuário/ }));

    expect(onDeactivate).toHaveBeenCalledWith("2");
    expect(toastMock).toHaveBeenCalledWith(
      "Bruno Costa foi desativado",
      expect.objectContaining({ action: expect.objectContaining({ label: "desfazer" }) }),
    );
  });

  it("reativar avisa que um e-mail foi enviado", async () => {
    const user = userEvent.setup();
    const onReactivate = vi.fn(async () => {});
    renderPar({ onReactivate });

    await abrirMenu(user, "Carlos Dias");
    await user.click(screen.getByRole("menuitem", { name: /Reativar usuário/ }));

    expect(onReactivate).toHaveBeenCalledWith("3");
    expect(toastMock.success).toHaveBeenCalledWith(
      "Carlos Dias foi reativado",
      expect.objectContaining({ description: expect.stringContaining("e-mail") }),
    );
  });

  it("o único admin ativo não pode ser desativado", async () => {
    const user = userEvent.setup();
    renderPar();

    await abrirMenu(user, "Ana Silva");

    // Ana é a única customer-admin ativa: o item existe, mas desabilitado.
    const item = screen.getByRole("menuitem", { name: /Desativar usuário/ });
    expect(item).toHaveAttribute("data-disabled");
  });

  it("falha ao persistir reverte o status", async () => {
    const user = userEvent.setup();
    const onDeactivate = vi.fn().mockRejectedValue(new Error("500"));
    renderPar({ onDeactivate });

    const linha = () => linhaDe("Bruno Costa");
    await abrirMenu(user, "Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Desativar usuário/ }));

    // Otimista marca inativo; a rejeição devolve ao estado anterior.
    await waitFor(() => expect(within(linha()).queryByText("inativo")).not.toBeInTheDocument());
  });
});

/* ── Menu do próprio usuário ──────────────────────────────────────────────── */

describe("MembersList — linha do próprio viewer", () => {
  it("oferece editar perfil em vez das ações administrativas", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={[
          member({ id: "1", full_name: "Viewer", email: "viewer@x.com" }),
          member({ id: "2", full_name: "Outro", email: "outro@x.com" }),
        ]}
      />,
    );

    const linha = linhaDe("Viewer");
    await user.click(within(linha).getByRole("button", { name: "Mais ações" }));

    await user.click(screen.getByRole("menuitem", { name: /Editar perfil/ }));
    expect(navigateMock).toHaveBeenCalledWith("/settings?tab=profile");
    expect(screen.queryByRole("menuitem", { name: /Remover/ })).not.toBeInTheDocument();
  });
});

/* ── Assentos ─────────────────────────────────────────────────────────────── */

describe("MembersList — indicador de assentos", () => {
  const doisMembros = [
    member({ id: "1", full_name: "Ana Silva" }),
    member({ id: "2", full_name: "Bruno Costa" }),
  ];

  it("mostra usados sobre o limite informado", () => {
    render(
      <MembersList source="customer" actions={TODAS_ACOES} members={doisMembros} seatsLimit={25} />,
    );
    expect(screen.getByText(/2\s*\/\s*25/)).toBeInTheDocument();
  });

  it("sem limite informado, cai no default", () => {
    render(<MembersList source="customer" actions={TODAS_ACOES} members={doisMembros} />);
    expect(screen.getByText(/2\s*\/\s*10/)).toBeInTheDocument();
  });

  it("hideSeatsCap esconde o indicador", () => {
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={doisMembros}
        hideSeatsCap
        seatsLimit={25}
      />,
    );
    expect(screen.queryByText(/2\s*\/\s*25/)).not.toBeInTheDocument();
  });
});

/* ── Convite em massa ─────────────────────────────────────────────────────── */

describe("MembersList — convite", () => {
  const umMembro = [member({ id: "1", full_name: "Ana Silva" })];

  async function convidar(user: ReturnType<typeof userEvent.setup>, email: string) {
    await user.click(screen.getByRole("button", { name: "Convidar" }));
    await user.type(screen.getByLabelText("Email do convidado"), email);
    await user.click(screen.getByRole("button", { name: /^Convidar 1$/ }));
  }

  it("delega ao backend quando onInvite existe, sem inserir na lista local", async () => {
    const user = userEvent.setup();
    const onInvite = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={TODAS_ACOES} members={umMembro} onInvite={onInvite} />,
    );

    await convidar(user, "nova@empresa.com");

    await waitFor(() =>
      // `role` chega ao backend; `name` não existe mais no payload (D7 — o nome
      // é escolhido pela pessoa convidada, na tela de aceite).
      expect(onInvite).toHaveBeenCalledWith([
        { email: "nova@empresa.com", role: "customer-member" },
      ]),
    );
    // A lista só muda no refresh do hook — o componente não insere sozinho.
    expect(within(tabela()).queryByText("nova")).not.toBeInTheDocument();
  });

  // ⚠️ Este caso SUBSTITUI "sem onInvite, insere o convidado no estado local com
  // role default da fonte" (11/09/2026). Aquele teste afirmava o fallback @mock
  // que o NFR-CLA-007 manda remover: ele inseria na lista uma pessoa inventada,
  // `status: 'active'`, indistinguível das reais até o próximo refresh. Desde
  // que o convite virou link de aceite, ninguém nasce ativo no ato do convite —
  // o estado que aquele teste guardava não existe mais em lugar nenhum.
  //
  // No lugar dele, a propriedade que interessa agora: nada é inserido na lista,
  // em nenhuma circunstância.
  it("nunca insere membro na lista local — nem com onInvite, nem sem", async () => {
    const user = userEvent.setup();
    const onInvite = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={TODAS_ACOES} members={umMembro} onInvite={onInvite} />,
    );

    await convidar(user, "nova@empresa.com");

    await waitFor(() => expect(onInvite).toHaveBeenCalled());
    expect(within(tabela()).queryByText("nova")).not.toBeInTheDocument();
    expect(within(tabela()).queryByText("nova@empresa.com")).not.toBeInTheDocument();
  });

  it("o seletor de perfil do modal chega ao payload", async () => {
    const user = userEvent.setup();
    const onInvite = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={TODAS_ACOES} members={umMembro} onInvite={onInvite} />,
    );

    await user.click(screen.getByRole("button", { name: "Convidar" }));
    await user.type(screen.getByLabelText("Email do convidado"), "chefe@empresa.com{Enter}");
    fireEvent.change(screen.getByLabelText(/Perfil de chefe@empresa.com/i), {
      target: { value: "customer-admin" },
    });
    await user.click(screen.getByRole("button", { name: /^Convidar 1$/ }));

    // Antes desta entrega a role morria no `handleBulkInvite`, que montava
    // `{ name, email }` — escolher "Admin" no modal criava um user.
    await waitFor(() =>
      expect(onInvite).toHaveBeenCalledWith([
        { email: "chefe@empresa.com", role: "customer-admin" },
      ]),
    );
  });

  // RN-CLA-025 — o sinal de assentos esgotados desabilita o convite e explica.
  it("assentos esgotados desabilitam o convite com motivo próprio", async () => {
    const user = userEvent.setup();
    render(
      <MembersList source="customer" actions={TODAS_ACOES} members={umMembro} seatsExhausted />,
    );

    await user.hover(screen.getByRole("button", { name: "Convidar" }));

    expect(await screen.findAllByText(/Sem assentos disponíveis/i)).not.toHaveLength(0);
  });

  // ⚠️ A precedência: pausado é o bloqueio mais forte. Mandar uma organização
  // pausada "contratar mais assentos" seria conselho inútil.
  it("pausado tem precedência sobre assentos esgotados", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={umMembro}
        inviteDisabledReason="Cliente pausado"
        seatsExhausted
      />,
    );

    await user.hover(screen.getByRole("button", { name: "Convidar" }));

    expect(await screen.findAllByText("Cliente pausado")).not.toHaveLength(0);
    expect(screen.queryByText(/Sem assentos disponíveis/i)).not.toBeInTheDocument();
  });

  it("convite desabilitado explica o motivo", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={umMembro}
        inviteDisabledReason="Cliente pausado"
      />,
    );

    await user.hover(screen.getByRole("button", { name: "Convidar" }));

    expect(await screen.findAllByText("Cliente pausado")).not.toHaveLength(0);
  });
});

/* ── Alterar role pelo menu ───────────────────────────────────────────────── */

describe("MembersList — alterar role pelo menu de ações", () => {
  const par = [
    member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
    member({ id: "2", full_name: "Bruno Costa", role: "customer-member" }),
  ];

  async function alterarRole(user: ReturnType<typeof userEvent.setup>, nome: string) {
    await user.click(within(linhaDe(nome)).getByRole("button", { name: "Mais ações" }));
    await user.click(screen.getByRole("menuitem", { name: /Alterar role/ }));
  }

  it("promove member para admin e persiste com a role NOVA", async () => {
    const user = userEvent.setup();
    const onChangeRole = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={par}
        onChangeRole={onChangeRole}
      />,
    );

    await alterarRole(user, "Bruno Costa");

    // ROLE_TOGGLE inverte customer-member ↔ customer-admin.
    expect(onChangeRole).toHaveBeenCalledWith("2", "customer-admin");
  });

  it("falha ao persistir reverte a role na tela", async () => {
    const user = userEvent.setup();
    const onChangeRole = vi.fn().mockRejectedValue(new Error("500"));
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={par}
        onChangeRole={onChangeRole}
      />,
    );

    await alterarRole(user, "Bruno Costa");

    await waitFor(() =>
      expect(within(linhaDe("Bruno Costa")).getByLabelText(/user/i)).toBeInTheDocument(),
    );
  });

  it("membro inativo não oferece alteração de role", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bruno Costa", status: "inactive" }),
        ]}
      />,
    );

    await user.click(within(linhaDe("Bruno Costa")).getByRole("button", { name: "Mais ações" }));

    expect(screen.queryByRole("menuitem", { name: /Alterar role/ })).not.toBeInTheDocument();
  });
});

/* ── Último acesso relativo ───────────────────────────────────────────────── */

describe("MembersList — último acesso relativo", () => {
  const haMinutos = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

  function renderCom(lastAccess: string | null) {
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        members={[member({ id: "1", full_name: "Ana Silva", last_access_at: lastAccess })]}
      />,
    );
    return linhaDe("Ana Silva");
  }

  it("até um minuto é 'agora'", () => {
    expect(within(renderCom(haMinutos(0))).getByText("agora")).toBeInTheDocument();
  });

  it("dentro da hora conta em minutos", () => {
    expect(within(renderCom(haMinutos(30))).getByText("há 30min")).toBeInTheDocument();
  });

  it("dentro do dia conta em horas", () => {
    expect(within(renderCom(haMinutos(5 * 60))).getByText("há 5h")).toBeInTheDocument();
  });

  it("dentro da semana conta em dias", () => {
    expect(within(renderCom(haMinutos(3 * 24 * 60))).getByText("há 3d")).toBeInTheDocument();
  });

  it("acima de uma semana vira data absoluta", () => {
    const linha = renderCom("2026-05-11T09:12:00.000Z");
    expect(within(linha).getByText("11 de mai. de 2026")).toBeInTheDocument();
  });
});

describe("MembersList — desfazer a desativação", () => {
  /**
   * ⚠️⚠️ DEFEITO CARACTERIZADO, NÃO CORRIGIDO (produção fora do escopo desta spec).
   *
   * O `onClick` do "desfazer" chama `handleToggleStatus(id)` de novo, mas o
   * closure entregue ao toast capturou o `members` do render ANTERIOR à
   * desativação. Nele o membro ainda está `active`, então a segunda passagem
   * recalcula `isDeactivating = true` e escolhe `onDeactivate` outra vez.
   *
   * Efeito medido: a linha volta a ativa na TELA (o `setMembers` usa callback e
   * lê o estado corrente), mas o backend recebe **desativar duas vezes** e o
   * usuário vê de novo o toast "foi desativado". Ou seja, a UI diz que
   * desfez e a persistência diz o contrário.
   *
   * Correção provável: ler o status pelo updater funcional em vez do `members`
   * capturado. Fica registrado para decisão do time.
   */
  it("desfazer devolve a linha para ativa na tela", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        onDeactivate={vi.fn(async () => {})}
        onReactivate={vi.fn(async () => {})}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bruno Costa" }),
        ]}
      />,
    );

    await user.click(within(linhaDe("Bruno Costa")).getByRole("button", { name: "Mais ações" }));
    await user.click(screen.getByRole("menuitem", { name: /Desativar usuário/ }));
    await waitFor(() =>
      expect(within(linhaDe("Bruno Costa")).getByText("inativo")).toBeInTheDocument(),
    );

    // O `sonner` está mockado, então o botão "desfazer" não existe no DOM — o
    // observável é o callback que o componente entregou ao toast.
    const [, opts] = toastMock.mock.calls[0] as [string, { action: { onClick: () => void } }];
    opts.action.onClick();

    await waitFor(() =>
      expect(within(linhaDe("Bruno Costa")).queryByText("inativo")).not.toBeInTheDocument(),
    );
  });

  it("mas persiste DESATIVAR de novo, em vez de reativar", async () => {
    const user = userEvent.setup();
    const onDeactivate = vi.fn(async () => {});
    const onReactivate = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={TODAS_ACOES}
        onDeactivate={onDeactivate}
        onReactivate={onReactivate}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bruno Costa" }),
        ]}
      />,
    );

    await user.click(within(linhaDe("Bruno Costa")).getByRole("button", { name: "Mais ações" }));
    await user.click(screen.getByRole("menuitem", { name: /Desativar usuário/ }));

    const [, opts] = toastMock.mock.calls[0] as [string, { action: { onClick: () => void } }];
    opts.action.onClick();

    // Este é o comportamento ATUAL, caracterizado para que a correção futura
    // quebre este teste de propósito — e não passe despercebida.
    await waitFor(() => expect(onDeactivate).toHaveBeenCalledTimes(2));
    expect(onReactivate).not.toHaveBeenCalled();
  });
});

/* ── Último admin ativo: rebaixar e remover bloqueados (T12 / RN-OAM-007) ─── */

describe("MembersList — bloqueio do último admin ativo", () => {
  const ACOES_CUSTOMER_ADMIN = {
    canInvite: true,
    canChangeRole: true,
    canRemove: true,
    canDeactivate: false,
  };

  async function abrirMenu(nome: string) {
    const user = userEvent.setup();
    await user.click(within(linhaDe(nome)).getByRole("button", { name: "Mais ações" }));
    return user;
  }

  it("único admin ativo: alterar role e remover ficam desabilitados", async () => {
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bruno Costa" }),
        ]}
      />,
    );

    await abrirMenu("Ana Silva");

    expect(screen.getByRole("menuitem", { name: /Alterar role/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("menuitem", { name: /Remover/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("o motivo aparece antes do clique, em tooltip", async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        members={[member({ id: "1", full_name: "Ana Silva", role: "customer-admin" })]}
      />,
    );

    await user.click(within(linhaDe("Ana Silva")).getByRole("button", { name: "Mais ações" }));
    await user.hover(screen.getByRole("menuitem", { name: /Remover/ }));

    await waitFor(() =>
      expect(
        screen.getAllByText("a organização ficaria sem admin ativo").length,
      ).toBeGreaterThan(0),
    );
  });

  it("havendo outro admin ativo, rebaixar funciona", async () => {
    const onChangeRole = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        onChangeRole={onChangeRole}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bia Nunes", role: "customer-admin" }),
        ]}
      />,
    );

    const user = await abrirMenu("Ana Silva");
    await user.click(screen.getByRole("menuitem", { name: /Alterar role/ }));

    await waitFor(() => expect(onChangeRole).toHaveBeenCalledWith("1", "customer-member"));
  });

  it("havendo outro admin ativo, remover funciona", async () => {
    const onRemove = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        onRemove={onRemove}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bia Nunes", role: "customer-admin" }),
        ]}
      />,
    );

    const user = await abrirMenu("Bia Nunes");
    await user.click(screen.getByRole("menuitem", { name: /Remover/ }));

    await waitFor(() => expect(onRemove).toHaveBeenCalledWith("2"));
  });

  // Rebaixar um dos dois admins deixa o outro sozinho: a lista reflete a
  // atualização otimista e a ação sobre o restante já aparece bloqueada, sem
  // esperar o próximo carregamento.
  it("rebaixar um dos dois admins bloqueia imediatamente as ações sobre o outro", async () => {
    const onChangeRole = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        onChangeRole={onChangeRole}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bia Nunes", role: "customer-admin" }),
        ]}
      />,
    );

    const user = await abrirMenu("Ana Silva");
    await user.click(screen.getByRole("menuitem", { name: /Alterar role/ }));
    await waitFor(() => expect(onChangeRole).toHaveBeenCalled());

    await user.click(within(linhaDe("Bia Nunes")).getByRole("button", { name: "Mais ações" }));
    expect(screen.getByRole("menuitem", { name: /Remover/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("admin desabilitado não conta como ativo: o admin restante segue bloqueado", async () => {
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bia Nunes", role: "customer-admin", status: "inactive" }),
        ]}
      />,
    );

    await abrirMenu("Ana Silva");

    expect(screen.getByRole("menuitem", { name: /Remover/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("membro comum nunca é bloqueado, mesmo com um único admin", async () => {
    const onRemove = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        onRemove={onRemove}
        members={[
          member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
          member({ id: "2", full_name: "Bruno Costa" }),
        ]}
      />,
    );

    const user = await abrirMenu("Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Remover/ }));

    await waitFor(() => expect(onRemove).toHaveBeenCalledWith("2"));
  });

  // D6 — o próprio usuário pode se rebaixar havendo outro admin. Hoje a linha do
  // viewer mostra só "Editar perfil": o auto-rebaixamento não tem entrada na UI,
  // e o caminho continua sendo o backend. Caracterizado aqui para que uma
  // mudança nessa regra quebre o teste de propósito.
  it("a própria linha do viewer segue mostrando apenas 'Editar perfil'", async () => {
    render(
      <MembersList
        source="customer"
        actions={ACOES_CUSTOMER_ADMIN}
        members={[
          member({ id: "1", full_name: "Viewer", email: "viewer@x.com", role: "customer-admin" }),
          member({ id: "2", full_name: "Bia Nunes", role: "customer-admin" }),
        ]}
      />,
    );

    await abrirMenu("Viewer");

    expect(screen.getByRole("menuitem", { name: /Editar perfil/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Remover/ })).not.toBeInTheDocument();
  });
});

/* ── mjv-admin passa por cima da trava do último admin (MGM-01..06) ───────── */

describe("MembersList — mjv-admin no drill-in do cliente", () => {
  const ACOES_MJV_ADMIN = { ...TODAS_ACOES, canOverrideLastAdmin: true, canManageMjvConsultants: true };
  const UNICO_ADMIN = [
    member({ id: "1", full_name: "Ana Silva", role: "customer-admin" }),
    member({ id: "2", full_name: "Bruno Costa" }),
  ];
  const CONSULTOR = member({
    id: "assign-1",
    full_name: "Edu Consultor",
    role: "mjv-member",
    mjv_user_id: "u-mjv",
  });

  async function abrirMenu(nome: string) {
    const user = userEvent.setup();
    await user.click(within(linhaDe(nome)).getByRole("button", { name: "Mais ações" }));
    return user;
  }

  it("único admin ativo: as três ações ficam habilitadas (MGM-01)", async () => {
    render(<MembersList source="customer" actions={ACOES_MJV_ADMIN} members={UNICO_ADMIN} />);

    await abrirMenu("Ana Silva");

    for (const nome of [/Alterar role/, /Desativar usuário/, /Remover/]) {
      expect(screen.getByRole("menuitem", { name: nome })).not.toHaveAttribute("aria-disabled");
    }
  });

  it("rebaixar o único admin pede confirmação e persiste ao confirmar (MGM-02)", async () => {
    const onChangeRole = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={ACOES_MJV_ADMIN} onChangeRole={onChangeRole} members={UNICO_ADMIN} />,
    );

    const user = await abrirMenu("Ana Silva");
    await user.click(screen.getByRole("menuitem", { name: /Alterar role/ }));

    await waitFor(() => expect(onChangeRole).toHaveBeenCalledWith("1", "customer-member"));
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining("sem administrador ativo") }),
    );
  });

  it("desistir da confirmação não rebaixa nem desativa (MGM-02)", async () => {
    confirmMock.mockResolvedValue(false);
    const onChangeRole = vi.fn(async () => {});
    const onDeactivate = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={ACOES_MJV_ADMIN}
        onChangeRole={onChangeRole}
        onDeactivate={onDeactivate}
        members={UNICO_ADMIN}
      />,
    );

    let user = await abrirMenu("Ana Silva");
    await user.click(screen.getByRole("menuitem", { name: /Alterar role/ }));
    user = await abrirMenu("Ana Silva");
    await user.click(screen.getByRole("menuitem", { name: /Desativar usuário/ }));

    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(2));
    expect(onChangeRole).not.toHaveBeenCalled();
    expect(onDeactivate).not.toHaveBeenCalled();
  });

  it("desativar o único admin pede confirmação e persiste ao confirmar (MGM-02)", async () => {
    const onDeactivate = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={ACOES_MJV_ADMIN} onDeactivate={onDeactivate} members={UNICO_ADMIN} />,
    );

    const user = await abrirMenu("Ana Silva");
    await user.click(screen.getByRole("menuitem", { name: /Desativar usuário/ }));

    await waitFor(() => expect(onDeactivate).toHaveBeenCalledWith("1"));
    expect(confirmMock).toHaveBeenCalledTimes(1);
  });

  it("remover o único admin avisa no diálogo de remoção (MGM-03)", async () => {
    const onRemove = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={ACOES_MJV_ADMIN} onRemove={onRemove} members={UNICO_ADMIN} />,
    );

    const user = await abrirMenu("Ana Silva");
    await user.click(screen.getByRole("menuitem", { name: /Remover/ }));

    await waitFor(() => expect(onRemove).toHaveBeenCalledWith("1"));
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Remover membro?",
        description: expect.stringContaining("sem administrador ativo"),
      }),
    );
  });

  it("membro comum segue sem confirmação extra ao rebaixar/promover (MGM-08)", async () => {
    const onChangeRole = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={ACOES_MJV_ADMIN} onChangeRole={onChangeRole} members={UNICO_ADMIN} />,
    );

    const user = await abrirMenu("Bruno Costa");
    await user.click(screen.getByRole("menuitem", { name: /Alterar role/ }));

    await waitFor(() => expect(onChangeRole).toHaveBeenCalledWith("2", "customer-admin"));
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it("singleton mjv-admin segue travado mesmo com o override", async () => {
    render(
      <MembersList
        source="customer"
        actions={ACOES_MJV_ADMIN}
        members={[member({ id: "9", full_name: "Mia Admin", role: "mjv-admin" })]}
      />,
    );

    await abrirMenu("Mia Admin");

    expect(screen.getByRole("menuitem", { name: /Desativar usuário/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("sem canManageMjvConsultants, a linha do consultor não tem menu (MGM-06)", () => {
    render(
      <MembersList
        source="customer"
        actions={{ ...ACOES_MJV_ADMIN, canManageMjvConsultants: false }}
        members={[...UNICO_ADMIN, CONSULTOR]}
      />,
    );

    expect(
      within(linhaDe("Edu Consultor")).queryByRole("button", { name: "Mais ações" }),
    ).not.toBeInTheDocument();
    expect(
      within(linhaDe("Ana Silva")).getByRole("button", { name: "Mais ações" }),
    ).toBeInTheDocument();
  });

  it("mjv-admin vê as três ações no consultor, com 'Remover do cliente' (MGM-09)", async () => {
    render(<MembersList source="customer" actions={ACOES_MJV_ADMIN} members={[...UNICO_ADMIN, CONSULTOR]} />);

    await abrirMenu("Edu Consultor");

    expect(screen.getByRole("menuitem", { name: /Alterar role/ })).not.toHaveAttribute("aria-disabled");
    expect(screen.getByRole("menuitem", { name: /Desativar usuário/ })).not.toHaveAttribute("aria-disabled");
    expect(screen.getByRole("menuitem", { name: /Remover do cliente/ })).not.toHaveAttribute("aria-disabled");
  });

  it("alterar role e desativar o consultor avisam que vale para todos os clientes (MGM-10)", async () => {
    const onChangeRole = vi.fn(async () => {});
    const onDeactivate = vi.fn(async () => {});
    render(
      <MembersList
        source="customer"
        actions={ACOES_MJV_ADMIN}
        onChangeRole={onChangeRole}
        onDeactivate={onDeactivate}
        members={[...UNICO_ADMIN, CONSULTOR]}
      />,
    );

    let user = await abrirMenu("Edu Consultor");
    await user.click(screen.getByRole("menuitem", { name: /Alterar role/ }));
    await waitFor(() => expect(onChangeRole).toHaveBeenCalledWith("assign-1", "mjv-admin"));
    user = await abrirMenu("Edu Consultor");
    await user.click(screen.getByRole("menuitem", { name: /Desativar usuário/ }));
    await waitFor(() => expect(onDeactivate).toHaveBeenCalledWith("assign-1"));

    expect(confirmMock).toHaveBeenCalledTimes(2);
    for (const [opts] of confirmMock.mock.calls) {
      expect(opts.description).toContain("todos os clientes");
    }
  });

  it("remover o consultor confirma a saída só deste cliente (MGM-11)", async () => {
    const onRemove = vi.fn(async () => {});
    render(
      <MembersList source="customer" actions={ACOES_MJV_ADMIN} onRemove={onRemove} members={[...UNICO_ADMIN, CONSULTOR]} />,
    );

    const user = await abrirMenu("Edu Consultor");
    await user.click(screen.getByRole("menuitem", { name: /Remover do cliente/ }));

    await waitFor(() => expect(onRemove).toHaveBeenCalledWith("assign-1"));
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Remover do cliente?", confirmLabel: "Remover do cliente" }),
    );
  });

  it("consultor mjv-admin não herda a trava de singleton (o backend decide)", async () => {
    render(
      <MembersList
        source="customer"
        actions={ACOES_MJV_ADMIN}
        members={[...UNICO_ADMIN, { ...CONSULTOR, role: "mjv-admin" }]}
      />,
    );

    await abrirMenu("Edu Consultor");

    expect(screen.getByRole("menuitem", { name: /Desativar usuário/ })).not.toHaveAttribute("aria-disabled");
  });
});
