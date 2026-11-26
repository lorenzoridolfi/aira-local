import { act, render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TenantDrillInContent } from "./TenantDrillInContent";
import type { Tenant } from "@/features/tenants/types";

/**
 * Componente de composição por papel: decide QUAIS blocos aparecem para
 * mjv-admin, mjv-member e mjv-internal, e repassa os overrides do overview.
 * Todos os filhos viram sondas — é a seleção e o repasse que estão sob teste.
 */
const props = vi.hoisted(() => ({
  snapshot: null as Record<string, unknown> | null,
  storage: null as Record<string, unknown> | null,
  tokens: null as Record<string, unknown> | null,
  tools: null as Record<string, unknown> | null,
  cliente: null as Record<string, unknown> | null,
  interno: null as Record<string, unknown> | null,
}));

function sonda(chave: keyof typeof props, testid: string) {
  return (p: Record<string, unknown>) => {
    props[chave] = p;
    return <div data-testid={testid} />;
  };
}

vi.mock("@/features/tenants/components/TenantSnapshotHeader", () => ({
  TenantSnapshotHeader: sonda("snapshot", "snapshot"),
}));
vi.mock("@/features/tenants/components/TenantStoragePanel", () => ({
  TenantStoragePanel: sonda("storage", "storage"),
}));
vi.mock("@/features/tenants/components/TenantTokensPanel", () => ({
  TenantTokensPanel: sonda("tokens", "tokens"),
}));
vi.mock("@/features/tenants/components/TenantToolsPanel", () => ({
  TenantToolsPanel: sonda("tools", "tools"),
}));
vi.mock("./ClienteMembersDrillIn", () => ({
  ClienteMembersDrillIn: sonda("cliente", "cliente"),
}));
vi.mock("./InternalMembersDrillIn", () => ({
  InternalMembersDrillIn: sonda("interno", "interno"),
}));

const overviewMock = vi.hoisted(() => vi.fn());
vi.mock("@/features/admin/hooks/use-customer-overview", () => ({
  useCustomerOverview: overviewMock,
}));

vi.mock("@/providers/TenantsProvider", () => ({
  useTenantsContext: () => ({ customerMutationCount: 3 }),
}));

const tenant: Tenant = {
  id: "t1",
  name: "Acme",
  slug: "acme",
  status: "ativo",
  member_count: 2,
  workspace_count: 0,
  seats_limit: 10,
  created_at: "2026-01-01T00:00:00.000Z",
};

const OVERVIEW = {
  kpis: {
    mrrBrl: 1000,
    aiCostBrl: 200,
    marginBrl: 800,
    healthScore: 90,
    storageUsedGb: 12,
    storageLimitGb: 500,
    aiTokensConsumed: 1000,
    aiTokensLimit: 5000,
    aiTokensBreakdown: {},
  },
  payment: { status: "ok" },
  members: [],
};

beforeEach(() => {
  for (const k of Object.keys(props) as (keyof typeof props)[]) props[k] = null;
  overviewMock.mockReturnValue({ useData: () => ({ data: null }) });
});

function renderConteudo(over: Partial<Parameters<typeof TenantDrillInContent>[0]> = {}) {
  const onUpdate = vi.fn();
  render(
    <TenantDrillInContent
      currentTenant={tenant}
      isMjvMember={false}
      isMjvInternal={false}
      onUpdate={onUpdate}
      {...over}
    />,
  );
  return { onUpdate };
}

describe("TenantDrillInContent — composição por papel", () => {
  it("mjv-admin vê snapshot, storage, tokens, tools e o bloco de cliente", () => {
    renderConteudo();

    expect(screen.getByTestId("snapshot")).toBeInTheDocument();
    expect(screen.getByTestId("storage")).toBeInTheDocument();
    expect(screen.getByTestId("tokens")).toBeInTheDocument();
    expect(screen.getByTestId("tools")).toBeInTheDocument();
    expect(screen.getByTestId("cliente")).toBeInTheDocument();
    expect(screen.queryByTestId("interno")).not.toBeInTheDocument();
  });

  it("mjv-member tem drill-in enxuto: só o bloco de cliente", () => {
    renderConteudo({ isMjvMember: true });

    expect(screen.queryByTestId("snapshot")).not.toBeInTheDocument();
    expect(screen.queryByTestId("storage")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tokens")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tools")).not.toBeInTheDocument();
    expect(screen.getByTestId("cliente")).toBeInTheDocument();
  });

  it("mjv-internal vê tools e a lista interna, sem snapshot nem consumo", () => {
    renderConteudo({ isMjvInternal: true });

    expect(screen.queryByTestId("snapshot")).not.toBeInTheDocument();
    expect(screen.queryByTestId("storage")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tokens")).not.toBeInTheDocument();
    expect(screen.getByTestId("tools")).toBeInTheDocument();
    expect(screen.getByTestId("interno")).toBeInTheDocument();
    expect(screen.queryByTestId("cliente")).not.toBeInTheDocument();
  });
});

describe("TenantDrillInContent — variante repassada ao bloco de cliente", () => {
  it("mjv-member vira a variante read-only", () => {
    renderConteudo({ isMjvMember: true });
    expect(props.cliente).toMatchObject({ variant: "mjv-member" });
  });

  it("mjv-admin usa a variante comercial", () => {
    renderConteudo();
    expect(props.cliente).toMatchObject({ variant: "commercial" });
  });
});

describe("TenantDrillInContent — busca do overview", () => {
  it("interno MJV não busca overview de cliente", () => {
    renderConteudo({ isMjvInternal: true });
    // `undefined` como id é o sinal que impede o fetch no hook.
    expect(overviewMock).toHaveBeenCalledWith(undefined, 3);
  });

  it("cliente real busca pelo id, com o contador de mutações como gatilho", () => {
    renderConteudo();
    expect(overviewMock).toHaveBeenCalledWith("t1", 3);
  });
});

describe("TenantDrillInContent — overrides do overview", () => {
  it("sem overview, os painéis ficam com os próprios dados", () => {
    renderConteudo();

    expect(props.snapshot?.overrideKpis).toBeUndefined();
    expect(props.snapshot?.overridePayment).toBeUndefined();
    expect(props.storage?.overrideData).toBeUndefined();
    expect(props.tokens?.overrideData).toBeUndefined();
    expect(props.cliente?.overrideMembers).toBeUndefined();
  });

  it("com overview, cada painel recebe só o recorte que lhe interessa", () => {
    overviewMock.mockReturnValue({ useData: () => ({ data: OVERVIEW }) });
    renderConteudo();

    expect(props.snapshot?.overrideKpis).toEqual({
      mrrBrl: 1000,
      aiCostBrl: 200,
      marginBrl: 800,
      healthScore: 90,
    });
    expect(props.snapshot?.overridePayment).toEqual({ status: "ok" });
    expect(props.storage?.overrideData).toEqual({ usedGb: 12, limitGb: 500 });
    expect(props.tokens?.overrideData).toEqual({
      consumed: 1000,
      limit: 5000,
      breakdown: {},
    });
    expect(props.cliente?.overrideMembers).toEqual([]);
  });
});

describe("TenantDrillInContent — propagação de update", () => {
  it("tools repassa o patch já com o id do tenant", async () => {
    const { onUpdate } = renderConteudo();

    await (props.tools?.onUpdate as (p: unknown) => Promise<void>)({ tools_enabled: {} });

    expect(onUpdate).toHaveBeenCalledWith("t1", { tools_enabled: {} });
  });

  it("o bloco de cliente também repassa com o id", async () => {
    const { onUpdate } = renderConteudo();

    await (props.cliente?.onUpdate as (p: unknown) => Promise<void>)({ welcome_email_auto: false });

    expect(onUpdate).toHaveBeenCalledWith("t1", { welcome_email_auto: false });
  });
});

/**
 * A lista de membros exibida vem de `overview.members` (traz `last_access_at`), não de
 * useCustomerMembers. O `customerMutationCount` só sobe em mutação de CLIENTE — então,
 * sem este segundo contador, convidar alguém re-buscava /members e a tela seguia velha.
 */
describe("TenantDrillInContent — revalidação do overview após mutação de membro", () => {
  it("mutação de membro incrementa a chave passada ao useCustomerOverview", async () => {
    renderConteudo();

    // Estado inicial: só o contador de mutação de cliente (mockado em 3).
    expect(overviewMock).toHaveBeenLastCalledWith("t1", 3);

    await act(async () => {
      (props.cliente?.onMembersChanged as () => void)();
    });

    expect(overviewMock).toHaveBeenLastCalledWith("t1", 4);
  });

  it("mutações sucessivas continuam avançando a chave", async () => {
    renderConteudo();

    await act(async () => {
      (props.cliente?.onMembersChanged as () => void)();
      (props.cliente?.onMembersChanged as () => void)();
    });

    expect(overviewMock).toHaveBeenLastCalledWith("t1", 5);
  });

  it("onMembersChanged tem referência estável entre renders", async () => {
    renderConteudo();
    const primeira = props.cliente?.onMembersChanged;

    await act(async () => {
      (props.cliente?.onMembersChanged as () => void)();
    });

    expect(props.cliente?.onMembersChanged).toBe(primeira);
  });
});
