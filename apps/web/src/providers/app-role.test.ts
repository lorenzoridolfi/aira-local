import { describe, it, expect } from "vitest";
import {
  canAccessSettings,
  canEditClientContext,
  canEditDossiers,
  canCreateSquad,
  canCurateLibrary,
  canManageSquad,
  canSeeMjvSections,
  isKnownAppRole,
  useCanPublishWorkspace,
} from "./app-role";

describe("isKnownAppRole", () => {
  it.each([
    "mjv-admin",
    "mjv-member",
    "customer-admin",
    "customer-member",
    "admin",
  ] as const)("aceita role conhecida %s", (r) => {
    expect(isKnownAppRole(r)).toBe(true);
  });

  it.each(["", "mjv", "unknown", null, undefined] as const)(
    "rejeita %s",
    (r) => {
      expect(isKnownAppRole(r)).toBe(false);
    },
  );
});

describe("canCreateSquad", () => {
  it("libera o mjv-admin", () => {
    expect(canCreateSquad("mjv-admin")).toBe(true);
  });

  /* O mjv-member barrado mesmo com a concessão que abre o Squad Studio: ele
     edita squads, não cria (usuário, 16/09). */
  it.each(["mjv-member", "customer-admin", "customer-member", "admin", null, undefined] as const)(
    "barra %s",
    (role) => {
      expect(canCreateSquad(role)).toBe(false);
    },
  );
});

describe("canCurateLibrary", () => {
  it("libera o mjv-admin", () => {
    expect(canCurateLibrary("mjv-admin")).toBe(true);
  });

  /* Este caso nasceu como tripwire: o mjv-member entrava em `canManageSquad`
     com concessão e NÃO aqui, e a divergência era o ponto. Em 23/09/2026 a
     decisão foi tomada e os dois convergiram — o estúdio virou mjv-admin puro.
     O caso fica, agora como piso: nenhum dos gates de curadoria/autoria pode
     descer abaixo de mjv-admin sem que alguém edite este arquivo. */
  it.each(["mjv-member", "customer-admin", "customer-member", "admin"] as const)(
    "barra %s",
    (role) => {
      expect(canCurateLibrary(role)).toBe(false);
    },
  );

  it.each([null, undefined] as const)("barra ausência de role (%s)", (role) => {
    expect(canCurateLibrary(role)).toBe(false);
  });
});

/* `canManageSquad` guarda o Squad Studio: o item da sidebar, as rotas
   `/canvas/studio/*` (StudioGuard) e a fronteira que monta o store
   (AuthoringBoundary). Até 23/09/2026 não tinha teste direto nenhum — a
   assinatura antiga pedia um segundo argumento (a concessão do mjv-member),
   que saiu junto com o ramo. */
describe("canManageSquad — o Squad Studio é só do mjv-admin", () => {
  it("libera o mjv-admin", () => {
    expect(canManageSquad("mjv-admin")).toBe(true);
  });

  /* O mjv-member é o caso que MUDOU: antes entrava com concessão. Se alguém
     reintroduzir esse ramo, este caso falha. */
  it.each(["mjv-member", "customer-admin", "customer-member", "admin"] as const)(
    "barra %s",
    (role) => {
      expect(canManageSquad(role)).toBe(false);
    },
  );

  it.each([null, undefined] as const)("barra ausência de role (%s)", (role) => {
    expect(canManageSquad(role)).toBe(false);
  });

  /* Os três gates da área coincidem hoje, e a coincidência é conteúdo: se um
     deles for afrouxado isoladamente, este caso mostra qual. */
  it.each(["mjv-admin", "mjv-member", "customer-admin", "customer-member", "admin"] as const)(
    "concorda com canCurateLibrary e canCreateSquad para %s",
    (role) => {
      expect(canManageSquad(role)).toBe(canCurateLibrary(role));
      expect(canManageSquad(role)).toBe(canCreateSquad(role));
    },
  );
});

/* O contexto do cliente (spec 2026-10-19 §5.7) é a única parte do Studio que o
   mjv-member edita: gate próprio, separado de `canManageSquad`, que segue só admin. */
describe("canEditClientContext", () => {
  it.each(["mjv-admin", "mjv-member"] as const)("libera %s", (role) => {
    expect(canEditClientContext(role)).toBe(true);
  });

  it.each(["customer-admin", "customer-member", "admin", null, undefined] as const)(
    "barra %s",
    (role) => {
      expect(canEditClientContext(role)).toBe(false);
    },
  );

  it("o member entra no contexto sem ganhar a autoria", () => {
    expect(canEditClientContext("mjv-member")).toBe(true);
    expect(canManageSquad("mjv-member")).toBe(false);
  });
});

/* O acervo de dossiês é do mjv-admin (spec 2026-10-20 §5.4): o mjv-member lê, e o que ele
   escreve é o dossiê do cliente, na aba dele (`canEditClientContext`). */
describe("canEditDossiers", () => {
  it("libera só o mjv-admin", () => {
    expect(canEditDossiers("mjv-admin")).toBe(true);
  });

  it.each(["mjv-member", "customer-admin", "customer-member", "admin", null, undefined] as const)(
    "barra %s",
    (r) => {
      expect(canEditDossiers(r)).toBe(false);
    },
  );

  it("o member segue lendo Dossiês e escrevendo o contexto do cliente", () => {
    expect(canSeeMjvSections("mjv-member")).toBe(true);
    expect(canEditClientContext("mjv-member")).toBe(true);
  });
});

/* Dossiês e Agentes são material da MJV (19/10): o cliente fica com Squads e
   Sessões na biblioteca. */
describe("canSeeMjvSections", () => {
  it.each(["mjv-admin", "mjv-member"] as const)("libera %s", (r) => {
    expect(canSeeMjvSections(r)).toBe(true);
  });

  it.each(["customer-admin", "customer-member", "admin", null, undefined] as const)(
    "barra %s",
    (r) => {
      expect(canSeeMjvSections(r)).toBe(false);
    },
  );
});

describe("app-role — exports", () => {
  it("exporta useCanPublishWorkspace como function", () => {
    expect(typeof useCanPublishWorkspace).toBe("function");
  });
});

/* Matriz de acesso de `/settings/*` (spec `settings-somente-mjv-admin`). O
   predicado recebe o `?tab=` CRU: as tabs legacy (`perfil`, `uso`) e a ausência
   de tab são negadas para quem não é mjv-admin — o resolver de legacy do
   `use-settings-navigation` não entra aqui. */
describe("canAccessSettings", () => {
  const SUBPATHS = [
    "/settings/dashboard",
    "/settings/usage",
    "/settings/plans",
    "/settings/email-templates",
    "/settings/email-templates/notifications/boas-vindas/customer-admin",
    "/settings/internals",
    "/settings/tenant/t-1",
  ];

  describe("mjv-admin — tudo", () => {
    it.each([
      ["/settings", "profile"],
      ["/settings", "overview"],
      ["/settings", null],
      ["/settings", "perfil"],
      ["/settings", "members"],
      ...SUBPATHS.map((p) => [p, null] as const),
    ] as const)("libera %s?tab=%s", (path, tab) => {
      expect(canAccessSettings("mjv-admin", path, tab)).toBe(true);
    });
  });

  describe.each(["customer-admin", "mjv-member"] as const)("%s — só Perfil e Visão geral", (role) => {
    it.each(["profile", "overview"])("libera /settings?tab=%s", (tab) => {
      expect(canAccessSettings(role, "/settings", tab)).toBe(true);
    });

    /* `/settings` sem tab é o caso que mudou para o customer-admin: antes caía
       na Visão geral por default, agora desloga (D4). */
    it("barra /settings sem tab", () => {
      expect(canAccessSettings(role, "/settings", null)).toBe(false);
    });

    it.each(["perfil", "uso", "membros", "members", "usage", "dashboard", "billing", "", "PROFILE"])(
      "barra /settings?tab=%s (legacy, outra tab ou valor inválido)",
      (tab) => {
        expect(canAccessSettings(role, "/settings", tab)).toBe(false);
      },
    );

    it.each(SUBPATHS)("barra %s, mesmo com tab permitida", (path) => {
      expect(canAccessSettings(role, path, null)).toBe(false);
      expect(canAccessSettings(role, path, "profile")).toBe(false);
    });
  });

  describe("customer-member — nada", () => {
    it.each([
      ["/settings", "profile"],
      ["/settings", "overview"],
      ["/settings", null],
      ...SUBPATHS.map((p) => [p, null] as const),
    ] as const)("barra %s?tab=%s", (path, tab) => {
      expect(canAccessSettings("customer-member", path, tab)).toBe(false);
    });
  });

  /* `admin` é role legada conhecida pelo AuthGuard; não está na matriz e não
     herda o acesso do customer-admin. */
  it.each(["admin", null, undefined] as const)("barra %s mesmo em ?tab=profile", (role) => {
    expect(canAccessSettings(role, "/settings", "profile")).toBe(false);
  });
});
