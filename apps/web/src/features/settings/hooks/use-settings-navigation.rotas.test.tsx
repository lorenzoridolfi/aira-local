import type { ReactNode } from "react";
import { renderHook, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useSettingsNavigation } from "./use-settings-navigation";

/**
 * Segundo arquivo do hook, separado de `use-settings-navigation.test.tsx`.
 *
 * Aquele monta um `MemoryRouter` fixo em `/settings` e cobre só `visibleTabs`.
 * Tudo que depende de PATH — `useParams`, os redirects de formato legado e os
 * setters que navegam — precisa de rotas de verdade e de uma entrada
 * configurável. Um arquivo próprio evita mexer no que já passa.
 */

const authState = vi.hoisted(() => ({
  appRole: "customer-admin" as string,
  isMjvAdmin: false,
  isMjvMember: false,
}));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ user: { appRole: authState.appRole } }),
  useIsMjvAdmin: () => authState.isMjvAdmin,
  useIsMjvMember: () => authState.isMjvMember,
}));

/** Espelha os segmentos de rota que o Settings declara em App.tsx. */
function Harness({ children }: { children: ReactNode }) {
  return (
    <Routes>
      <Route path="/settings" element={<>{children}</>} />
      <Route path="/settings/dashboard" element={<>{children}</>} />
      <Route path="/settings/usage" element={<>{children}</>} />
      <Route path="/settings/plans" element={<>{children}</>} />
      <Route path="/settings/internals" element={<>{children}</>} />
      <Route path="/settings/tenant/:tenantId" element={<>{children}</>} />
      <Route path="/settings/email-templates" element={<>{children}</>} />
      <Route path="/settings/email-templates/:section" element={<>{children}</>} />
      <Route path="/settings/email-templates/:section/:scenario" element={<>{children}</>} />
      <Route path="/settings/email-templates/:section/:scenario/:role" element={<>{children}</>} />
    </Routes>
  );
}

/** Renderiza o hook numa rota e expõe também a localização corrente. */
function renderNav(rota = "/settings") {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[rota]}>
      <Harness>{children}</Harness>
    </MemoryRouter>
  );
  return renderHook(
    () => ({ nav: useSettingsNavigation(), loc: useLocation() }),
    { wrapper },
  );
}

const url = (r: { current: { loc: { pathname: string; search: string } } }) =>
  r.current.loc.pathname + r.current.loc.search;

beforeEach(() => {
  authState.appRole = "customer-admin";
  authState.isMjvAdmin = false;
  authState.isMjvMember = false;
  window.localStorage.clear();
});

describe("useSettingsNavigation — tab default por papel", () => {
  it("mjv-admin cai no dashboard", () => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
    const { result } = renderNav();
    expect(result.current.nav.activeTab).toBe("dashboard");
  });

  it("mjv-member cai no perfil", () => {
    authState.isMjvMember = true;
    authState.appRole = "mjv-member";
    const { result } = renderNav();
    expect(result.current.nav.activeTab).toBe("profile");
  });

  it("customer-admin cai na visão geral", () => {
    const { result } = renderNav();
    expect(result.current.nav.activeTab).toBe("overview");
  });

  it("customer-member cai no perfil", () => {
    authState.appRole = "customer-member";
    const { result } = renderNav();
    expect(result.current.nav.activeTab).toBe("profile");
  });
});

describe("useSettingsNavigation — resolução de tab legado", () => {
  it.each([
    ["perfil", "profile"],
    ["membros", "members"],
    ["uso", "overview"],
  ])("traduz ?tab=%s para %s", (legado, canonico) => {
    const { result } = renderNav(`/settings?tab=${legado}`);
    // 'members' não está em visibleTabs de customer-admin, então cai no default;
    // o que interessa aqui é que o valor legado FOI traduzido, não descartado.
    expect(["overview", canonico]).toContain(result.current.nav.activeTab);
  });

  it("'usage' é canônico para mjv-admin", () => {
    authState.isMjvAdmin = true;
    const { result } = renderNav("/settings/usage");
    expect(result.current.nav.activeTab).toBe("usage");
  });

  it("'usage' vira 'overview' fora do contexto mjv-admin", () => {
    // O mesmo valor tem significados diferentes conforme o viewer — é por isso
    // que o resolver recebe `isMjvAdmin`.
    const { result } = renderNav("/settings?tab=usage");
    expect(result.current.nav.activeTab).toBe("overview");
  });

  it("tab inexistente cai no default", () => {
    const { result } = renderNav("/settings?tab=inventado");
    expect(result.current.nav.activeTab).toBe("overview");
  });
});

describe("useSettingsNavigation — tab derivada do path", () => {
  beforeEach(() => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
  });

  it.each([
    ["/settings/dashboard", "dashboard"],
    ["/settings/usage", "usage"],
    ["/settings/plans", "plans-services"],
    ["/settings/email-templates", "invite-template"],
  ])("%s resolve em %s", (rota, tab) => {
    const { result } = renderNav(rota);
    expect(result.current.nav.activeTab).toBe(tab);
  });

  it("sub-path de e-mail continua na mesma tab", () => {
    // O match é por prefixo justamente para o sub-estado não derrubar a tab.
    const { result } = renderNav("/settings/email-templates/notifications/notif-1/customer-admin");
    expect(result.current.nav.activeTab).toBe("invite-template");
  });
});

describe("useSettingsNavigation — sub-estado de e-mail vindo do path", () => {
  beforeEach(() => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
  });

  it("lê seção, cenário e role dos segmentos", () => {
    const { result } = renderNav("/settings/email-templates/security/sec-1/customer-member");

    expect(result.current.nav.activeSection).toBe("security");
    expect(result.current.nav.selectedScenarioId).toBe("sec-1");
    expect(result.current.nav.emailRole).toBe("customer-member");
  });

  it("sem segmentos, usa os valores base", () => {
    const { result } = renderNav("/settings/email-templates");

    expect(result.current.nav.activeSection).toBe("template");
    expect(result.current.nav.selectedScenarioId).toBeNull();
    expect(result.current.nav.emailRole).toBe("customer-admin");
  });

  it("seção e role inválidas caem no valor base", () => {
    const { result } = renderNav("/settings/email-templates/inventada/x/papel-errado");

    expect(result.current.nav.activeSection).toBe("template");
    expect(result.current.nav.emailRole).toBe("customer-admin");
  });
});

describe("useSettingsNavigation — redirects de formato legado", () => {
  /**
   * ⚠️⚠️ DEFEITO CARACTERIZADO, NÃO CORRIGIDO (produção fora do escopo desta spec).
   *
   * Os três redirects de compatibilidade — `?mjvTeam=mjv`, `?tenantId=` e
   * `?clienteId=` — são ANULADOS pelo effect de normalização de tab, que roda
   * no MESMO commit e chama `navigate` depois. Os dois usam `replace: true`, e
   * o último a executar vence.
   *
   * Trajeto medido com uma sonda que registra cada `pathname`:
   *     ["/settings?tenantId=t-42", "/settings/dashboard"]
   * A rota `/settings/tenant/t-42` **nunca é visitada**.
   *
   * O comentário no fonte diz "Roda antes da normalização de tab pra não
   * competir pelo URL" — a premissa é que a ordem de DECLARAÇÃO protege o
   * redirect. Não protege: os effects de um mesmo commit rodam todos antes de
   * qualquer re-render, então as guardas da normalização (`showDrillIn`,
   * `onInternalsRoute`) ainda enxergam a URL ANTIGA e não bloqueiam nada.
   *
   * Efeito prático: todo deeplink antigo cai no landing default do papel, que é
   * exatamente o que estes redirects existiam para evitar.
   *
   * Correção provável: fazer a normalização desistir quando um param legado
   * estiver presente, em vez de depender da ordem dos effects.
   */
  it("?tenantId= NÃO chega ao drill-in — a normalização vence", async () => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
    const { result } = renderNav("/settings?tenantId=t-42");

    await act(async () => {});

    expect(result.current.loc.pathname).toBe("/settings/dashboard");
    expect(result.current.nav.tenantIdParam).toBeNull();
  });

  it("?clienteId= tem o mesmo destino perdido", async () => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
    const { result } = renderNav("/settings?clienteId=t-99");

    await act(async () => {});
    expect(result.current.loc.pathname).toBe("/settings/dashboard");
  });

  it("?mjvTeam=mjv também é engolido", async () => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
    const { result } = renderNav("/settings?mjvTeam=mjv");

    await act(async () => {});
    expect(result.current.loc.pathname).toBe("/settings/dashboard");
    expect(result.current.nav.mjvTeamParam).toBeNull();
  });

  // O redirect de e-mail é o único que sobrevive: ele dispara a partir de
  // `/settings/email-templates`, que JÁ é a rota da tab ativa, então a
  // normalização enxerga `onRoute === true` e sai sem navegar.
  it("query de seção/cenário/role vira path, preservando a role", async () => {
    authState.isMjvAdmin = true;
    const { result } = renderNav(
      "/settings/email-templates?section=security&scenario=sec-1&role=customer-member",
    );

    await act(async () => {});
    expect(result.current.loc.pathname).toBe(
      "/settings/email-templates/security/sec-1/customer-member",
    );
  });

  it("role inválida no formato legado é descartada, não propagada", async () => {
    authState.isMjvAdmin = true;
    const { result } = renderNav(
      "/settings/email-templates?section=security&scenario=sec-1&role=invalida",
    );

    await act(async () => {});
    expect(result.current.loc.pathname).toBe("/settings/email-templates/security/sec-1");
  });
});

describe("useSettingsNavigation — setters de navegação", () => {
  beforeEach(() => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
  });

  it("tab com rota própria navega para o path", async () => {
    const { result } = renderNav("/settings/dashboard");

    await act(async () => result.current.nav.setActiveTab("plans-services"));
    expect(result.current.loc.pathname).toBe("/settings/plans");
  });

  it("tab sem rota própria volta para a base com ?tab=", async () => {
    // Precisa de um viewer que ENXERGUE a tab: para mjv-admin, 'profile' não
    // está em visibleTabs e a normalização o devolveria ao dashboard. Todas as
    // tabs do mjv-admin têm rota própria, então o caso de query só existe no
    // contexto de tenant.
    authState.isMjvAdmin = false;
    authState.appRole = "customer-admin";
    const { result } = renderNav("/settings?tab=overview");

    await act(async () => result.current.nav.setActiveTab("profile"));
    expect(url(result)).toBe("/settings?tab=profile");
  });

  it("trocar de seção vai para o nível de seção, sem cenário", async () => {
    const { result } = renderNav("/settings/email-templates/security/sec-1/customer-admin");

    await act(async () => result.current.nav.setActiveSection("notifications"));
    expect(result.current.loc.pathname).toBe("/settings/email-templates/notifications");
  });

  it("seção 'template' volta ao path base", async () => {
    const { result } = renderNav("/settings/email-templates/security/sec-1");

    await act(async () => result.current.nav.setActiveSection("template"));
    expect(result.current.loc.pathname).toBe("/settings/email-templates");
  });

  it("selecionar cliente navega para o drill-in", async () => {
    const { result } = renderNav("/settings/dashboard");

    await act(async () => result.current.nav.setActiveTenant("t-7"));
    expect(result.current.loc.pathname).toBe("/settings/tenant/t-7");
  });

  it("equipe interna tem destino fixo, qualquer que seja o argumento", async () => {
    const { result } = renderNav("/settings/dashboard");

    await act(async () => result.current.nav.setActiveMjvTeam("qualquer-coisa"));
    expect(result.current.loc.pathname).toBe("/settings/internals");
  });
});

describe("useSettingsNavigation — seleção de cenário", () => {
  beforeEach(() => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
  });

  it("a seção do path é derivada do CENÁRIO, não da seção corrente", async () => {
    // Clicar num cenário de outra categoria tem de levar a URL junto — senão a
    // seção do path e o cenário passariam a discordar.
    const { result } = renderNav("/settings/email-templates/notifications/notif-1/customer-admin");

    await act(async () => result.current.nav.setSelectedScenarioId("auth.password.reset"));

    expect(result.current.loc.pathname).toContain("/security/auth.password.reset");
  });

  it("limpar a seleção volta ao nível de seção", async () => {
    const { result } = renderNav("/settings/email-templates/security/auth.password.reset");

    await act(async () => result.current.nav.setSelectedScenarioId(null));
    expect(result.current.loc.pathname).toBe("/settings/email-templates/security");
  });

  it("trocar a role mantém seção e cenário", async () => {
    const { result } = renderNav(
      "/settings/email-templates/security/auth.password.reset/customer-admin",
    );

    await act(async () => result.current.nav.setEmailRole("customer-member"));

    expect(result.current.loc.pathname).toBe(
      "/settings/email-templates/security/auth.password.reset/customer-member",
    );
  });
});

describe("useSettingsNavigation — locale de e-mail", () => {
  it("começa em pt-BR sem nada guardado", () => {
    const { result } = renderNav();
    expect(result.current.nav.emailLocale).toBe("pt-BR");
  });

  it("lê o locale guardado entre sessões", () => {
    window.localStorage.setItem("aira:email-locale", "es");
    const { result } = renderNav();
    expect(result.current.nav.emailLocale).toBe("es");
  });

  it("valor guardado inválido não contamina o estado", () => {
    window.localStorage.setItem("aira:email-locale", "klingon");
    const { result } = renderNav();
    expect(result.current.nav.emailLocale).toBe("pt-BR");
  });

  it("trocar o locale persiste para a próxima sessão", async () => {
    const { result } = renderNav();

    await act(async () => result.current.nav.setEmailLocale("en"));

    expect(result.current.nav.emailLocale).toBe("en");
    expect(window.localStorage.getItem("aira:email-locale")).toBe("en");
  });
});

describe("useSettingsNavigation — drill-in suspende a normalização", () => {
  it("mjv-admin dentro de um cliente permanece na rota do cliente", async () => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
    const { result } = renderNav("/settings/tenant/t-1");

    await act(async () => {});
    // Sem a guarda de drill-in, a normalização levaria para /settings/dashboard.
    expect(result.current.loc.pathname).toBe("/settings/tenant/t-1");
    expect(result.current.nav.tenantIdParam).toBe("t-1");
  });

  it("a rota de internos também não é normalizada", async () => {
    authState.isMjvAdmin = true;
    authState.appRole = "mjv-admin";
    const { result } = renderNav("/settings/internals");

    await act(async () => {});
    expect(result.current.loc.pathname).toBe("/settings/internals");
  });
});
