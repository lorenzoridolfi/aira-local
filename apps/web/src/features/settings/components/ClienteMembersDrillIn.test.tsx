import { render, screen, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ClienteMembersDrillIn } from "./ClienteMembersDrillIn";
import type { Tenant } from "@/features/tenants/types";
import type { Member } from "@/features/settings/types";

/**
 * Componente de fiação: não renderiza UI própria, decide o que entregar ao
 * `MembersList` e ao `OperationsPanel`. Por isso os dois filhos são
 * substituídos por sondas que expõem as props recebidas — é nelas que a
 * lógica deste arquivo se manifesta.
 */
const propsRecebidas = vi.hoisted(() => ({
  membersList: null as Record<string, unknown> | null,
  operations: null as Record<string, unknown> | null,
}));

vi.mock("./MembersList", () => ({
  MembersList: (props: Record<string, unknown>) => {
    propsRecebidas.membersList = props;
    return <div data-testid="members-list" />;
  },
}));

vi.mock("@/features/tenants/components/OperationsPanel", () => ({
  OperationsPanel: (props: Record<string, unknown>) => {
    propsRecebidas.operations = props;
    return <div data-testid="operations-panel" />;
  },
}));

const customerMembersMock = vi.hoisted(() => vi.fn());
vi.mock("@/features/tenants/hooks/use-customer-members", () => ({
  useCustomerMembers: customerMembersMock,
}));

const updateMjvFeatureFlags = vi.hoisted(() => vi.fn(async () => {}));
const removeFromCustomer = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/features/tenants/hooks/use-mjv-assignments", () => ({
  useMjvAssignments: () => ({
    useData: vi.fn(),
    updateFeatureFlags: updateMjvFeatureFlags,
    removeFromCustomer,
  }),
}));

const internos = vi.hoisted(() => ({
  role: vi.fn(async () => {}),
  disable: vi.fn(async () => {}),
  enable: vi.fn(async () => {}),
}));
vi.mock("@/features/admin/hooks/use-update-internal-member-role", () => ({
  useUpdateInternalMemberRole: () => ({ mutate: internos.role, loading: false }),
}));
vi.mock("@/features/admin/hooks/use-disable-internal-member", () => ({
  useDisableInternalMember: () => ({ disable: internos.disable, enable: internos.enable, loading: false }),
}));

const toastErrorMock = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastErrorMock, success: vi.fn() } }));

const tenantsContextMock = vi.hoisted(() => vi.fn());
vi.mock("@/providers/TenantsProvider", () => ({
  useTenantsContext: tenantsContextMock,
}));

const membro = (id: string): Member => ({
  id,
  full_name: `Membro ${id}`,
  email: `${id}@x.com`,
  role: "customer-member",
  status: "active",
});

function makeTenant(over: Partial<Tenant> = {}): Tenant {
  return {
    id: "t1",
    name: "Acme",
    slug: "acme",
    status: "ativo",
    member_count: 2,
    workspace_count: 0,
    seats_limit: 10,
    created_at: "2026-01-01T00:00:00.000Z",
    plan_id: "m",
    ...over,
  };
}

const acoesCrud = {
  invite: vi.fn(async () => {}),
  updateRole: vi.fn(),
  remove: vi.fn(),
  disable: vi.fn(),
  enable: vi.fn(),
  updateFeatureFlags: vi.fn(),
  resendInvitation: vi.fn(async () => {}),
  revokeInvitation: vi.fn(async () => {}),
};

/** Estado padrão do hook. `invitations` entra na conta de assentos, então o
 *  default é lista vazia — os casos que precisam de pendente sobrescrevem. */
const estadoDoHook = (over: Record<string, unknown> = {}) => ({
  members: [membro("1"), membro("2")],
  invitations: [],
  invitationsLoading: false,
  ...acoesCrud,
  ...over,
});

beforeEach(() => {
  propsRecebidas.membersList = null;
  propsRecebidas.operations = null;
  acoesCrud.invite.mockClear().mockResolvedValue(undefined);
  customerMembersMock.mockReturnValue(estadoDoHook());
  tenantsContextMock.mockReturnValue({ customerMutationCount: 0 });
});

function renderDrillIn(over: Partial<Parameters<typeof ClienteMembersDrillIn>[0]> = {}) {
  const onUpdate = vi.fn();
  render(
    <ClienteMembersDrillIn tenant={makeTenant()} onUpdate={onUpdate} {...over} />,
  );
  return { onUpdate };
}

const lista = () => propsRecebidas.membersList!;
const ops = () => propsRecebidas.operations!;

describe("ClienteMembersDrillIn — motivo do convite bloqueado", () => {
  it("cliente pausado tem precedência sobre o limite de assentos", () => {
    // Os dois motivos valem ao mesmo tempo: pausado E lotado. Reativar é
    // pré-requisito de qualquer convite, então é essa a mensagem.
    customerMembersMock.mockReturnValue(estadoDoHook());
    renderDrillIn({ tenant: makeTenant({ status: "pausado", seats_limit: 2 }) });

    expect(lista().inviteDisabledReason).toBe("Reative o cliente para convidar usuários");
  });

  // ⚠️ MUDOU EM 11/09/2026: o limite de assentos saiu de `inviteDisabledReason`
  // (string) e virou `seatsExhausted` (booleano). A precedência entre pausado e
  // assentos passou a morar no `MembersList` — antes esta tela e a Visão geral
  // aplicavam a mesma regra cada uma do seu jeito. A propriedade guardada aqui é
  // a mesma: com os assentos cheios, o convite fica bloqueado.
  it("assentos esgotados sinalizam por seatsExhausted, não por texto", () => {
    renderDrillIn({ tenant: makeTenant({ seats_limit: 2 }) });
    expect(lista().seatsExhausted).toBe(true);
    expect(lista().inviteDisabledReason).toBeUndefined();
  });

  // ⚠️ Convite pendente reserva assento (D1) — é a mesma fórmula do backend
  // (`GetSeatUsageUseCase`). Sem somá-los, a tela liberaria o botão e o backend
  // recusaria o convite.
  it("convites pendentes contam para o limite de assentos", () => {
    customerMembersMock.mockReturnValue(
      estadoDoHook({
        members: [membro("1")],
        invitations: [{ id: "inv-1", email: "x@y.com", role: "customer-member", expiresAt: "", createdAt: "", invitedBy: null }],
      }),
    );

    renderDrillIn({ tenant: makeTenant({ seats_limit: 2 }) });

    // 1 membro + 1 convite pendente = 2 de 2 assentos.
    expect(lista().seatsExhausted).toBe(true);
  });

  it("pausado continua tendo precedência sobre assentos esgotados", () => {
    renderDrillIn({ tenant: makeTenant({ status: "pausado", seats_limit: 2 }) });
    // Os dois sinais sobem; quem decide a ordem é o MembersList.
    expect(lista().inviteDisabledReason).toBe("Reative o cliente para convidar usuários");
    expect(lista().seatsExhausted).toBe(true);
  });

  it("com vaga sobrando, nada bloqueia", () => {
    renderDrillIn({ tenant: makeTenant({ seats_limit: 10 }) });
    expect(lista().inviteDisabledReason).toBeUndefined();
  });

  it("cliente sem plano não conta assentos", () => {
    // `seatsFull` exige `plan_id`: sem plano contratado não há cap a aplicar.
    renderDrillIn({ tenant: makeTenant({ seats_limit: 1, plan_id: undefined }) });
    expect(lista().inviteDisabledReason).toBeUndefined();
  });

  it("variantes sem cap de assentos ignoram o limite", () => {
    renderDrillIn({ tenant: makeTenant({ seats_limit: 1 }), variant: "operational" });
    expect(lista().inviteDisabledReason).toBeUndefined();
    expect(lista().hideSeatsCap).toBe(true);
  });
});

describe("ClienteMembersDrillIn — variantes", () => {
  it("commercial entrega todas as ações de CRUD", () => {
    renderDrillIn({ variant: "commercial" });

    expect(lista().source).toBe("customer");
    expect(lista().onChangeRole).toBeTypeOf("function");
    expect(lista().onRemove).toBeTypeOf("function");
    expect(lista().onDeactivate).toBeTypeOf("function");
    expect(lista().onReactivate).toBeTypeOf("function");
    expect(lista().onFeatureFlagChange).toBeTypeOf("function");
    expect(lista().hideSeatsCap).toBe(false);
  });

  it("operational usa a fonte MJV e NÃO entrega CRUD de cliente", () => {
    renderDrillIn({ variant: "operational" });

    // source 'mjv-team': os callbacks de useCustomerMembers não se aplicam.
    expect(lista().source).toBe("mjv-team");
    expect(lista().onChangeRole).toBeUndefined();
    expect(lista().onRemove).toBeUndefined();
    expect(lista().onInvite).toBeUndefined();
    expect(lista().members).toBeUndefined();
  });

  it("mjv-member é read-only sobre a fonte de cliente", () => {
    renderDrillIn({ variant: "mjv-member" });

    expect(lista().source).toBe("customer");
    expect(lista().actions).toMatchObject({
      canChangeRole: false,
      canDeactivate: false,
      canRemove: false,
      canInvite: false,
    });
    expect(lista().hideSeatsCap).toBe(true);
  });
});

describe("ClienteMembersDrillIn — lista exibida", () => {
  it("sem override, mostra os membros do hook", () => {
    renderDrillIn();
    expect(lista().members).toHaveLength(2);
  });

  it("overrideMembers substitui só a exibição, não as ações", async () => {
    acoesCrud.remove.mockClear();
    renderDrillIn({ overrideMembers: [membro("99")] });

    expect(lista().members).toEqual([membro("99")]);
    // As ações continuam vindo do hook, não do override: o handler entregue é
    // um despachante (consultor MJV × membro), mas membro do cliente cai no hook.
    await act(async () => { await (lista().onRemove as (id: string) => Promise<void>)("99"); });
    expect(acoesCrud.remove).toHaveBeenCalledWith("99");
  });
});

describe("ClienteMembersDrillIn — e-mail de boas-vindas", () => {
  it("ligado por default quando o tenant não diz o contrário", () => {
    renderDrillIn({ tenant: makeTenant({ welcome_email_auto: undefined }) });
    // A regra é `!== false`: só um `false` explícito desliga.
    expect(lista().welcomeEmailEnabled).toBe(true);
  });

  it("desligado só com false explícito", () => {
    renderDrillIn({ tenant: makeTenant({ welcome_email_auto: false }) });
    expect(lista().welcomeEmailEnabled).toBe(false);
  });

  it("a troca propaga como patch do tenant", async () => {
    const { onUpdate } = renderDrillIn();
    await (lista().onWelcomeEmailChange as (v: boolean) => Promise<void>)(false);
    expect(onUpdate).toHaveBeenCalledWith({ welcome_email_auto: false });
  });
});

describe("ClienteMembersDrillIn — painel de operações", () => {
  it("commercial mostra cobrança, consumo e equipe MJV", () => {
    renderDrillIn({ variant: "commercial" });
    expect(ops()).toMatchObject({ hideBilling: false, hideUsage: false });
    expect(ops().mjvTeam).toBeDefined();
  });

  it("operational esconde cobrança e a equipe MJV", () => {
    renderDrillIn({ variant: "operational" });
    // No drill-in interno a própria lista já é a equipe MJV.
    expect(ops()).toMatchObject({ hideBilling: true, hideUsage: false, mjvTeam: undefined });
  });

  it("mjv-member esconde cobrança e consumo, mas vê a equipe", () => {
    renderDrillIn({ variant: "mjv-member" });
    expect(ops()).toMatchObject({ hideBilling: true, hideUsage: true });
    expect(ops().mjvTeam).toBeDefined();
  });
});

// A tela do cliente separa quem é do cliente de quem é da MJV pelo e-mail:
// todo `@mjv.*` — consultor alocado ou cadastrado no próprio tenant — vai para
// a "Equipe MJV nesse cliente", com as mesmas ações da lista de cima.
describe("ClienteMembersDrillIn — usuários do cliente × equipe MJV", () => {
  const doCliente = membro("u-1");
  const mjvDoTenant: Member = { ...membro("u-2"), email: "ana@mjv.com.br", role: "mjv-member" };
  const consultorAlocado: Member = {
    ...membro("assign-1"), email: "bia@MJV.com.br", role: "mjv-admin", mjv_user_id: "mjv-1",
  };
  const overrideMembers = [doCliente, mjvDoTenant, consultorAlocado];

  type Equipe = { count: number; content: { props: Record<string, unknown> } };
  const equipe = () => ops().mjvTeam as Equipe;

  it("a lista de cima traz só quem não é @mjv", () => {
    renderDrillIn({ overrideMembers });
    expect(lista().members).toEqual([doCliente]);
  });

  it("a equipe MJV traz todo @mjv, alocado ou do tenant", () => {
    renderDrillIn({ overrideMembers });
    expect(equipe().count).toBe(2);
    expect(equipe().content.props.members).toEqual([mjvDoTenant, consultorAlocado]);
  });

  it("a equipe MJV recebe as mesmas ações e permissões da lista de cima", () => {
    renderDrillIn({ overrideMembers });
    const props = equipe().content.props;
    for (const acao of ["onChangeRole", "onRemove", "onDeactivate", "onReactivate", "onFeatureFlagChange"]) {
      expect(props[acao]).toBe(lista()[acao]);
    }
    expect(props.actions).toBe(lista().actions);
    expect(props.onInvite).toBeUndefined();
  });

  it("ação na equipe MJV sobre o consultor alocado vai para a rota MJV", async () => {
    removeFromCustomer.mockClear().mockResolvedValue(undefined);
    renderDrillIn({ overrideMembers });
    const remover = equipe().content.props.onRemove as (id: string) => Promise<void>;
    await act(async () => { await remover("assign-1"); });
    expect(removeFromCustomer).toHaveBeenCalledWith("mjv-1");
  });

  it("os assentos usados seguem contando o @mjv do tenant", () => {
    customerMembersMock.mockReturnValue(estadoDoHook({ members: [doCliente, mjvDoTenant] }));
    renderDrillIn({ overrideMembers });
    expect(lista().seatsUsed).toBe(2);
  });

  it("sem o painel de operações (Visão geral) ninguém sai da lista", () => {
    renderDrillIn({ overrideMembers, showOperations: false });
    expect(lista().members).toEqual(overrideMembers);
  });

  it("sem ninguém @mjv a equipe vem vazia", () => {
    renderDrillIn({ overrideMembers: [doCliente] });
    expect(equipe().count).toBe(0);
  });
});

describe("ClienteMembersDrillIn — montagem", () => {
  it("renderiza a lista e o painel de operações", () => {
    renderDrillIn();
    expect(screen.getByTestId("members-list")).toBeInTheDocument();
    expect(screen.getByTestId("operations-panel")).toBeInTheDocument();
  });
});

// O overview mistura membros do cliente e consultores MJV alocados; o `id` do
// consultor é o da ATRIBUIÇÃO. Mandá-lo para `/members/:memberId` dava
// MEMBER_NOT_FOUND ao trocar a tool de Pesquisa Quali dele.
describe("ClienteMembersDrillIn — flag de consultor MJV vai para a rota MJV", () => {
  const consultor: Member = { ...membro("assign-1"), role: "mjv-member", mjv_user_id: "mjv-1" };
  const flags = [{ name: "pesquisa_quali", enable: true }];

  beforeEach(() => {
    updateMjvFeatureFlags.mockClear();
    acoesCrud.updateFeatureFlags.mockClear();
  });

  it("consultor MJV: chama a rota MJV pelo usuário e avisa o dono da lista", async () => {
    const onMembersChanged = vi.fn();
    renderDrillIn({ overrideMembers: [membro("u-1"), consultor], onMembersChanged });

    const trocar = lista().onFeatureFlagChange as (id: string, f: typeof flags) => Promise<void>;
    await act(async () => { await trocar("assign-1", flags); });

    expect(updateMjvFeatureFlags).toHaveBeenCalledWith("mjv-1", flags);
    expect(acoesCrud.updateFeatureFlags).not.toHaveBeenCalled();
    expect(onMembersChanged).toHaveBeenCalled();
  });

  it("membro do cliente: segue na rota de membros", async () => {
    renderDrillIn({ overrideMembers: [membro("u-1"), consultor] });

    const trocar = lista().onFeatureFlagChange as (id: string, f: typeof flags) => Promise<void>;
    await act(async () => { await trocar("u-1", flags); });

    expect(acoesCrud.updateFeatureFlags).toHaveBeenCalledWith("u-1", flags);
    expect(updateMjvFeatureFlags).not.toHaveBeenCalled();
  });
});

/* ── D4 — ações sobre o consultor MJV vão para as rotas MJV ──────────────── */

describe("ClienteMembersDrillIn — ações sobre consultor MJV", () => {
  const consultor: Member = { ...membro("assign-1"), role: "mjv-member", mjv_user_id: "mjv-1" };
  type Acao = (id: string, ...args: unknown[]) => Promise<void>;

  beforeEach(() => {
    removeFromCustomer.mockClear().mockResolvedValue(undefined);
    internos.role.mockClear().mockResolvedValue(undefined);
    internos.disable.mockClear().mockResolvedValue(undefined);
    internos.enable.mockClear().mockResolvedValue(undefined);
    acoesCrud.updateRole.mockClear();
    acoesCrud.remove.mockClear();
    acoesCrud.disable.mockClear();
    acoesCrud.enable.mockClear();
    toastErrorMock.mockClear();
  });

  it("alterar role usa a rota interna pelo usuário MJV e avisa o dono da lista", async () => {
    const onMembersChanged = vi.fn();
    renderDrillIn({ overrideMembers: [membro("u-1"), consultor], onMembersChanged });

    await act(async () => { await (lista().onChangeRole as Acao)("assign-1", "mjv-admin"); });

    expect(internos.role).toHaveBeenCalledWith("mjv-1", "mjv-admin");
    expect(acoesCrud.updateRole).not.toHaveBeenCalled();
    expect(onMembersChanged).toHaveBeenCalled();
  });

  it("desativar e reativar usam as rotas internas", async () => {
    renderDrillIn({ overrideMembers: [consultor] });

    await act(async () => { await (lista().onDeactivate as Acao)("assign-1"); });
    await act(async () => { await (lista().onReactivate as Acao)("assign-1"); });

    expect(internos.disable).toHaveBeenCalledWith("mjv-1");
    expect(internos.enable).toHaveBeenCalledWith("mjv-1");
    expect(acoesCrud.disable).not.toHaveBeenCalled();
    expect(acoesCrud.enable).not.toHaveBeenCalled();
  });

  it("remover desfaz só a alocação e avisa o dono da lista", async () => {
    const onMembersChanged = vi.fn();
    renderDrillIn({ overrideMembers: [consultor], onMembersChanged });

    await act(async () => { await (lista().onRemove as Acao)("assign-1"); });

    expect(removeFromCustomer).toHaveBeenCalledWith("mjv-1");
    expect(acoesCrud.remove).not.toHaveBeenCalled();
    expect(onMembersChanged).toHaveBeenCalled();
  });

  it("falha na rota MJV avisa e propaga, para a lista reverter", async () => {
    internos.disable.mockRejectedValue(new Error("422"));
    const onMembersChanged = vi.fn();
    renderDrillIn({ overrideMembers: [consultor], onMembersChanged });

    await expect((lista().onDeactivate as Acao)("assign-1")).rejects.toThrow("422");
    expect(toastErrorMock).toHaveBeenCalledWith("Não foi possível desativar o consultor");
    expect(onMembersChanged).not.toHaveBeenCalled();
  });

  it("membro do cliente segue nas rotas de membros", async () => {
    renderDrillIn({ overrideMembers: [membro("u-1"), consultor] });

    await act(async () => { await (lista().onChangeRole as Acao)("u-1", "customer-admin"); });
    await act(async () => { await (lista().onRemove as Acao)("u-1"); });
    await act(async () => { await (lista().onDeactivate as Acao)("u-1"); });

    expect(acoesCrud.updateRole).toHaveBeenCalledWith("u-1", "customer-admin");
    expect(acoesCrud.remove).toHaveBeenCalledWith("u-1");
    expect(acoesCrud.disable).toHaveBeenCalledWith("u-1");
    expect(internos.role).not.toHaveBeenCalled();
    expect(removeFromCustomer).not.toHaveBeenCalled();
  });
});
