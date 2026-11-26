/**
 * LibraryView — biblioteca do Squads (/canvas/library).
 *
 * O que roda de VERDADE aqui é o LibraryView: derivação da seção pelo pathname
 * (incluindo a home) e — o miolo — a sincronização de times ao salvar/excluir
 * um expert. O que é stubado é a
 * fronteira dos filhos pesados (explorers, dialogs), e os stubs NÃO são inertes:
 * eles despejam as props observáveis (squads/experts/selection) e disparam os
 * callbacks, de modo que o efeito real de cada handler é o que o teste afirma.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import type {
  Expert,
  ExpertSkill,
  ExpertSquad,
  ExplorerSelection,
  ProfilesTab,
  SquadMember,
} from "./types";
import type { ExpertFormValues } from "./library/ExpertFormDialog";
import type { SquadFormValues } from "./library/SquadFormDialog";

/* ── Estado de controle dos mocks (içado junto com os `vi.mock`) ── */
const held = vi.hoisted(() => ({
  confirmResult: true,
  loading: false,
  experts: [] as object[],
  squads: [] as object[],
  /** Perfis do CORPUS — a aba Perfis lê daqui, não de `experts`. */
  profiles: [] as object[],
  profilesLoading: false,
  /** Squads do CORPUS — a aba Squads lê daqui, não de `squads`. */
  corpusSquads: [] as object[],
  orchestrators: [] as object[],
  corpusSquadsLoading: false,
  /** `entryKey` recebido em cada render pelos hooks de Squads e de Perfis — é a chave
      do `useFetch` deles; mudar = nova requisição (spec `library-recarrega-ao-entrar`). */
  squadsKeys: [] as Array<number | undefined>,
  profilesKeys: [] as Array<number | undefined>,
  /** Perfil demo-febraban ligado? Default desligado — é o padrão da plataforma. */
  isDemoFebraban: false,
  /** Valores que o ExpertFormDialog stub devolve no "Salvar". */
  expertForm: {} as object,
  toastSuccess: vi.fn(),
  /** Liga o adapter REAL do catálogo no lugar do dobro — ver o teste de integração no fim. */
  adapterReal: false,
  /** Papel cura o acervo (mjv-admin)? Default LIGADO: é o estado em que o resto
      da suíte foi escrito, e os testes do gate ligam/desligam explicitamente. */
  canCurate: true,
}));

vi.mock("sonner", () => ({ toast: { success: held.toastSuccess } }));

vi.mock("./lib/use-squad-catalog", () => ({
  useSquadCatalog: () => ({
    experts: held.experts,
    squads: held.squads,
    liveSquads: held.squads,
    previewSquads: [],
    triageScript: null,
    loading: held.loading,
    error: null,
    refresh: () => {},
    squadById: () => undefined,
    expertById: () => undefined,
    expertsOf: () => [],
    leadOf: () => undefined,
    engineSlugOf: () => undefined,
  }),
}));

// Perfis do corpus (`GET /squad/v1/catalog/profiles`) — mockado na mesma fronteira do
// catálogo acima. Sem isto, o import real puxaria `useFetch` → `@/lib/api` →
// `api-mocks`, que exige exports de `@/mocks` que este arquivo não stuba.
vi.mock("./lib/use-library-profiles", () => ({
  useLibraryProfiles: (entryKey?: number) => {
    held.profilesKeys.push(entryKey);
    return { profiles: held.profiles, loading: held.profilesLoading, error: null };
  },
}));

/* A aba Squads lê todas as squads de `GET /squad/v1/catalog/squads`, via o catálogo
   (spec `api-ai-squad-v4-library-sessions`). Os campos de `held` e as asserções sobre a
   tela seguem os mesmos — o que se testa aqui é a tela, não a fonte. */
/* Delega ao módulo real quando `held.adapterReal` está ligado. Os testes desta suíte
   exercitam a TELA com fixtures; o do fim exercita a tela com o adapter de verdade, lendo
   a resposta da requisição (`held.squads`) — o dobro sozinho provaria só o dobro. */
/* O adapter real busca `/squad/v1/catalog/squads` pelo `useFetch` — mockado na fronteira
   dele (o import real puxaria `@/lib/api` → `api-mocks`). A resposta é `held.squads`, o
   mesmo dado que o catálogo devolve; nenhuma outra leitura desta tela usa o `useFetch` real. */
vi.mock("@/hooks/use-fetch", () => ({
  default: (url: string | null) => ({
    data: url === "/squad/v1/catalog/squads" ? held.squads : null,
    loading: false,
    error: null,
  }),
}));
vi.mock("./lib/catalog-library-squads", async (importOriginal) => {
  const real = await importOriginal<typeof import("./lib/catalog-library-squads")>();
  return {
    ...real,
    useCatalogLibrarySquads: (entryKey?: number) => {
      held.squadsKeys.push(entryKey);
      return held.adapterReal
        ? real.useCatalogLibrarySquads(entryKey)
        : {
            squads: held.corpusSquads,
            orchestrators: held.orchestrators,
            loading: held.corpusSquadsLoading,
            error: null,
          };
    },
  };
});

vi.mock("@/hooks/use-confirm", () => ({
  useConfirm: () => () => Promise.resolve(held.confirmResult),
}));

/* Gate de curadoria — mockado na fronteira do helper, e NÃO do `AuthProvider`:
   o import real dele puxaria `@/lib/api` → `api-mocks`, que exige exports de
   `@/mocks` que este arquivo não stuba (mesma razão do `demo-profile` abaixo).
   O mock é TOTAL de propósito: `importOriginal` reabriria essa cadeia. Se um dia
   outro módulo desta árvore importar outro export de `app-role`, o vitest falha
   alto ("No X export is defined on the mock") — e não em silêncio. */
vi.mock("@/providers/app-role", () => ({
  useCanCurateLibrary: () => held.canCurate,
}));

/* Perfil demo-febraban — mockado na fronteira do helper (a fonte única), e não
   do AuthProvider: o import real puxaria `@/lib/api` → `api-mocks`, que exige
   exports de `@/mocks` que este arquivo não stuba. */
vi.mock("@/providers/demo-profile", () => ({
  useIsDemoFebraban: () => held.isDemoFebraban,
}));
// Personas são objeto à parte (fora do catálogo) — irrelevantes aqui.
vi.mock("@/mocks", () => ({ MOCK_PERSONA_GROUPS: [] }));

/* ── Stubs instrumentados dos filhos ── */

vi.mock("./components/SquadsExplorer", () => ({
  SquadsExplorer: ({ squads, experts }: { squads: ExpertSquad[]; experts: Expert[] }) => (
    <div
      data-testid="squads-explorer"
      data-squads={JSON.stringify(squads)}
      data-expert-ids={JSON.stringify(experts.map((e) => e.id))}
      /* Objetos inteiros, e não só os ids: é o que permite afirmar sobre a
         APRESENTAÇÃO do expert (avatar, grupo, traços) no explorer de Times. */
      data-experts={JSON.stringify(experts)}
    />
  ),
}));

vi.mock("./components/ExpertsExplorer", () => ({
  ExpertsExplorer: ({
    experts,
    selection,
    profileTab,
    onSelect,
    onEditExpert,
    onResetSelection,
  }: {
    experts: Expert[];
    selection: ExplorerSelection | null;
    profileTab: ProfilesTab;
    onSelect: (s: ExplorerSelection) => void;
    onEditExpert?: (expert: Expert) => void;
    onResetSelection: () => void;
  }) => (
    <div
      data-testid="experts-explorer"
      data-experts={JSON.stringify(experts)}
      data-selection={JSON.stringify(selection)}
      data-profile-tab={profileTab}
      data-can-edit={onEditExpert ? "sim" : "nao"}
    >
      {experts.map((expert) => (
        <div key={expert.id}>
          <button type="button" onClick={() => onSelect({ kind: "expert", expertId: expert.id })}>
            {`selecionar ${expert.id}`}
          </button>
          {onEditExpert && (
            <button type="button" onClick={() => onEditExpert(expert)}>
              {`editar ${expert.id}`}
            </button>
          )}
        </div>
      ))}
      <button type="button" onClick={onResetSelection}>
        limpar seleção
      </button>
    </div>
  ),
}));

/* Stub instrumentado do explorer de Conhecimento: despeja o `query` recebido e
   expõe o `usedBy` como botão por doc, de modo que o teste prova o vínculo
   reverso derivado no LibraryView — não o desenho do explorer, que tem suíte
   própria. */
vi.mock("@/features/knowledge/KnowledgeExplorer", () => ({
  KnowledgeExplorer: ({
    query,
    usedBy,
    canUpload,
  }: {
    query: string;
    usedBy: (docId: string) => string[];
    canUpload: boolean;
  }) => (
    <div
      data-testid="knowledge-explorer"
      data-query={query}
      data-used-by={JSON.stringify(usedBy("doc-1"))}
      data-can-upload={canUpload ? "sim" : "nao"}
    />
  ),
}));

vi.mock("./library/LibrarySessions", () => ({
  LibrarySessions: ({ squads }: { squads: ExpertSquad[] }) => (
    <div data-testid="library-sessions" data-squad-ids={JSON.stringify(squads.map((s) => s.id))} />
  ),
}));

vi.mock("./library/ExpertFormDialog", () => ({
  ExpertFormDialog: ({
    open,
    expert,
    squads,
    kindNoun,
    onSave,
    onDelete,
  }: {
    open: boolean;
    expert: Expert | null;
    squads: ExpertSquad[];
    kindNoun?: string;
    onSave: (values: ExpertFormValues) => void;
    onDelete?: () => void;
  }) => {
    if (!open) return null;
    return (
      <div
        data-testid="expert-dialog"
        data-expert-id={expert?.id ?? ""}
        data-kind-noun={kindNoun}
        data-squads={JSON.stringify(squads)}
      >
        <button type="button" onClick={() => onSave(held.expertForm as unknown as ExpertFormValues)}>
          salvar expert
        </button>
        {onDelete && (
          <button type="button" onClick={onDelete}>
            excluir expert
          </button>
        )}
      </div>
    );
  },
}));

vi.mock("./library/SquadFormDialog", () => ({
  SquadFormDialog: ({
    open,
    onDelete,
    onSave,
  }: {
    open: boolean;
    onDelete?: () => void;
    onSave: (values: SquadFormValues) => void;
  }) =>
    open ? (
      <div data-testid="squad-dialog" data-can-delete={onDelete ? "sim" : "nao"}>
        <button
          type="button"
          onClick={() => onSave({ name: "Squad do dialog" } as unknown as SquadFormValues)}
        >
          salvar squad
        </button>
      </div>
    ) : null,
}));

// O DropdownMenu do Radix não abre em jsdom por clique sintético (mesma
// decisão de AppSidebarMVP.test.tsx): pass-through mantém os itens no DOM e o
// que se prova aqui é o ramo do header, não o portal do Radix.
vi.mock("@aira/ui/components/dropdown-menu", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuItem: ({
      children,
      onClick,
    }: {
      children?: React.ReactNode;
      onClick?: () => void;
    }) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
    DropdownMenuTrigger: Pass,
  };
});

import { LibraryView } from "./LibraryView";

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
// Mock TOTAL (sem `importOriginal`): a aba Squads passou a importar `useTenantScope`, e o
// módulo real puxaria `@/lib/api` → `api-mocks`. Export que faltar falha alto no vitest.
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: "tenant-de-teste" }),
  useTenantScope: () => ({ customerHeaders: undefined }),
}));


/* ── Fixtures ── */

// Tipo de retorno anotado de propósito: sem ele, `icon: "research"` (que NÃO existe
// em SkillIconKey) passava despercebido — o compilador só reclamou quando o `held`
// deixou de ser Record<string, unknown>.
const skill = (id: string): ExpertSkill => ({
  id,
  name: id,
  description: "",
  icon: "checklist",
  files: [],
  folders: [],
});

function makeExpert(id: string, over: Partial<Expert> = {}): Expert {
  return {
    id,
    name: `Nome ${id}`,
    role: "Papel",
    description: "Descrição",
    traits: [],
    sexo: "Feminino",
    idade: 30,
    tone: "blue",
    skills: [],
    ...over,
  };
}

/* `status: "preview"` por padrão: desde `library-squads-do-corpus`, a aba Squads mostra os
   times do CORPUS mais os `preview` do seed — um squad de seed marcado `live` é
   deliberadamente SUBSTITUÍDO pelo manifesto correspondente e não aparece. Os testes que
   afirmam sobre a aba precisam de um squad que sobreviva ao filtro; quem testa o corpus usa
   `held.corpusSquads`. */
function makeSquad(id: string, over: Partial<ExpertSquad> = {}): ExpertSquad {
  return {
    id,
    name: `Time ${id}`,
    mission: "Missão",
    status: "preview",
    leadId: "",
    leadTitle: "Lead",
    members: [],
    keywords: [],
    ...over,
  };
}

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="loc" data-path={location.pathname} data-search={location.search}>
      {JSON.stringify(location.state ?? null)}
    </div>
  );
}

type LibraryEntry = string | { pathname: string; search?: string; state?: unknown };

/** A árvore da tela — separada do `render` para o `rerender` reusar a mesma. */
function libraryTree(entry: LibraryEntry) {
  return (
    <MemoryRouter initialEntries={[entry]}>
      <LibraryView />
      <LocationProbe />
    </MemoryRouter>
  );
}

function renderLibrary(entry: LibraryEntry = "/canvas/library/squads") {
  return render(libraryTree(entry));
}

/** JSON despejado num atributo do stub. */
function dump<T>(testId: string, attr: string): T {
  return JSON.parse(screen.getByTestId(testId).getAttribute(attr) ?? "null") as T;
}

const squadsNoDialog = () => dump<ExpertSquad[]>("expert-dialog", "data-squads");
const membersOf = (squads: ExpertSquad[], id: string): SquadMember[] =>
  squads.find((s) => s.id === id)?.members ?? [];
const leadOf = (squads: ExpertSquad[], id: string) => squads.find((s) => s.id === id)?.leadId;

const path = () => screen.getByTestId("loc").getAttribute("data-path");

beforeEach(() => {
  held.confirmResult = true;
  held.loading = false;
  held.experts = [];
  held.squads = [];
  held.profiles = [];
  held.profilesLoading = false;
  held.corpusSquads = [];
  held.orchestrators = [];
  held.corpusSquadsLoading = false;
  held.squadsKeys = [];
  held.profilesKeys = [];
  held.adapterReal = false;
  held.expertForm = {};
  held.isDemoFebraban = false;
  held.canCurate = true;
  held.toastSuccess.mockClear();
});

/** Botão de volta para a home dentro do aside — `null` quando o rótulo do grupo
    é texto inerte (perfil demo-febraban). Ver a nota de `aria-hidden` abaixo. */
const homeButton = (aside: HTMLElement) =>
  aside.querySelector('button[aria-label^="Voltar para a home"]');

describe("LibraryView — aside por perfil", () => {
  /* ⭐ O aside do aira-demo-febraban não tem Sessões: lá ela é item da sidebar
     PRIMÁRIA do perfil. Na plataforma a AppSidebarMVP só aponta para
     /canvas/library — remover Sessões do aside para todos deixaria a página
     sem nenhum caminho de navegação (spec R-02). */
  it("perfil padrão: Sessões no aside, e o aside monta também na rota de Sessões", () => {
    renderLibrary("/canvas/library/sessions");

    const aside = screen.getByRole("complementary");
    expect(within(aside).getByRole("button", { name: "Sessões" })).toBeInTheDocument();
    /* Por atributo, não por role: numa seção o aside monta COLAPSADO, e nesse
       estado o rótulo do grupo é `aria-hidden` — sai da árvore de
       acessibilidade sem sair do DOM. O que se afirma aqui é que ele é o botão
       de home (existe e tem ação), não que esteja exposto agora. */
    expect(homeButton(aside)).not.toBeNull();
  });

  it("perfil demo-febraban: aside sem Sessões e sem volta para a home", () => {
    held.isDemoFebraban = true;
    renderLibrary("/canvas/library/squads");

    const aside = screen.getByRole("complementary");
    expect(within(aside).getByRole("button", { name: "Squads" })).toBeInTheDocument();
    expect(
      within(aside).queryByRole("button", { name: "Sessões" }),
    ).not.toBeInTheDocument();
    // Mesmo motivo do teste acima: a busca é por atributo. Aqui o rótulo do
    // grupo é <span>, então não há botão de home nenhum no DOM.
    expect(homeButton(aside)).toBeNull();
  });

  it("perfil demo-febraban: na rota de Sessões o aside não monta", () => {
    held.isDemoFebraban = true;
    renderLibrary("/canvas/library/sessions");

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    // A página em si continua lá — o que some é só a coluna de seções.
    expect(screen.getByTestId("library-sessions")).toBeInTheDocument();
  });
});

describe("LibraryView — seção derivada do segmento de rota", () => {
  it("a rota-base é a home: overview, sem header de seção", () => {
    held.squads = [makeSquad("sq-1")];
    renderLibrary("/canvas/library");

    // A home não é uma seção — nenhum título de seção no header.
    expect(screen.queryByRole("heading", { name: "Squads" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("squads-explorer")).not.toBeInTheDocument();
    // Os três cards de navegação do overview.
    expect(screen.getByRole("button", { name: /Grupos de experts/ })).toBeInTheDocument();
  });

  it("os cards da home navegam para as seções", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library");

    await user.click(screen.getByRole("button", { name: /Grupos de experts/ }));
    expect(path()).toBe("/canvas/library/squads");
  });

  it("/squads mostra o título e a vitrine", () => {
    held.corpusSquads = [makeSquad("sq-1")];
    renderLibrary("/canvas/library/squads");

    expect(screen.getByRole("heading", { name: "Squads" })).toBeInTheDocument();
    expect(screen.getByTestId("squads-explorer")).toBeInTheDocument();
    expect(dump<ExpertSquad[]>("squads-explorer", "data-squads")).toHaveLength(1);
  });

  it("/profiles mostra Perfis com as tabs de perfil", async () => {
    const user = userEvent.setup();
    held.experts = [makeExpert("e1")];
    renderLibrary("/canvas/library/profiles");

    expect(screen.getByRole("heading", { name: "Perfis" })).toBeInTheDocument();
    expect(screen.getByTestId("experts-explorer")).toHaveAttribute("data-profile-tab", "expert");

    await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
    expect(screen.getByTestId("experts-explorer")).toHaveAttribute(
      "data-profile-tab",
      "stakeholder",
    );
  });

  it("/sessions mostra Sessões, e o aside continua montado", () => {
    held.squads = [makeSquad("sq-1")];
    renderLibrary("/canvas/library/sessions");

    expect(screen.getByRole("heading", { name: "Sessões" })).toBeInTheDocument();
    expect(screen.getByTestId("library-sessions")).toBeInTheDocument();
    // Sessões voltou a ser seção da biblioteca: o aside monta aqui também.
    expect(screen.getByRole("button", { name: "Perfis" })).toBeInTheDocument();
  });

  it("o aside navega entre as três seções", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/squads");

    await user.click(screen.getByRole("button", { name: "Perfis" }));
    expect(path()).toBe("/canvas/library/profiles");
  });

  it("nenhuma navegação do aside cai fora da biblioteca", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/squads");

    for (const label of ["Perfis", "Sessões", "Squads"]) {
      await user.click(screen.getByRole("button", { name: label }));
      expect(path()).toMatch(/^\/canvas\/library/);
    }
  });

  it("o rótulo do aside volta para a home", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/profiles");

    // Numa seção o aside entra colapsado, e colapsado o rótulo sai da árvore de
    // acessibilidade (aria-hidden). Expandir primeiro é o caminho do usuário.
    await user.click(screen.getByRole("button", { name: "Expandir painel" }));
    await user.click(screen.getByRole("button", { name: /Voltar para a home/i }));
    expect(path()).toBe("/canvas/library");
  });

  it("?tab= legado redireciona pro segmento; desconhecido cai na home", () => {
    const { unmount } = renderLibrary({
      pathname: "/canvas/library",
      search: "?tab=activity",
    });
    expect(path()).toBe("/canvas/library/sessions");
    unmount();

    renderLibrary({ pathname: "/canvas/library", search: "?tab=inexistente" });
    expect(path()).toBe("/canvas/library");
  });

  it("em Perfis o '+ Criar' segue a aba ativa", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/profiles");

    expect(screen.getByRole("button", { name: /criar expert/i })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
    expect(screen.getByRole("button", { name: /criar stakeholder/i })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /personas sintéticas/i }));
    await user.click(screen.getByRole("button", { name: /criar persona/i }));
    expect(path()).toBe("/personas/briefing");
  });

  it("em Squads o '+ Criar squad' abre o form direto, sem dropdown", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/squads");

    await user.click(screen.getByRole("button", { name: /criar squad/i }));
    expect(screen.getByTestId("squad-dialog")).toBeInTheDocument();
  });
});

describe("LibraryView — seed do catálogo", () => {
  it("enquanto o catálogo carrega nada é semeado", () => {
    held.loading = true;
    held.squads = [makeSquad("sq-1")];
    held.experts = [makeExpert("e1")];
    renderLibrary("/canvas/library/squads");
    expect(dump<ExpertSquad[]>("squads-explorer", "data-squads")).toEqual([]);
  });

  it("o squad vindo do SquadCreationChat entra no catálogo e o router state é limpo", () => {
    held.corpusSquads = [makeSquad("sq-1")];
    held.squads = [makeSquad("sq-1")];
    held.experts = [makeExpert("e1")];
    renderLibrary({
      pathname: "/canvas/library/squads",
      state: { newSquad: makeSquad("sq-novo"), newExperts: [makeExpert("e-novo")] },
    });

    expect(dump<ExpertSquad[]>("squads-explorer", "data-squads").map((s) => s.id)).toEqual([
      "sq-1",
      "sq-novo",
    ]);
    expect(dump<string[]>("squads-explorer", "data-expert-ids")).toEqual(["e1", "e-novo"]);
    // O state é consumido uma vez: recarregar a rota não reinjeta.
    expect(screen.getByTestId("loc")).toHaveTextContent("null");
  });
});

describe("LibraryView — salvar expert sincroniza os times", () => {
  /** Abre o dialog de edição do expert pelo explorer de perfis. */
  async function abrirEdicao(user: ReturnType<typeof userEvent.setup>, expertId: string) {
    renderLibrary("/canvas/library/profiles");
    await user.click(screen.getByRole("button", { name: `editar ${expertId}` }));
    return screen.getByTestId("expert-dialog");
  }

  it("entra no time marcado com TODAS as habilidades, sai do antigo promovendo o lead e não toca no alheio", async () => {
    const user = userEvent.setup();
    // Em `profiles` (a aba Perfis lê daqui) E em `experts` (a aba Times resolve os
    // membros de lá) — é o caso real de um agente que existe no corpus e no seed.
    held.profiles = held.experts = [
      makeExpert("e1", { skills: [skill("s1"), skill("s2")] }),
      makeExpert("e2"),
    ];
    held.corpusSquads = [
      makeSquad("sq-antigo", {
        leadId: "e1",
        members: [
          { expertId: "e1", skillIds: ["s1"] },
          { expertId: "e2", skillIds: [] },
        ],
      }),
      makeSquad("sq-novo", { leadId: "e2", members: [{ expertId: "e2", skillIds: [] }] }),
      makeSquad("sq-alheio", { leadId: "e2", members: [{ expertId: "e2", skillIds: [] }] }),
    ];
    held.expertForm = {
      name: "Nome novo",
      role: "Papel",
      description: "d",
      traits: [],
      knowledgeIds: [],
      squadIds: ["sq-novo"],
    };

    await abrirEdicao(user, "e1");
    await user.click(screen.getByRole("button", { name: "salvar expert" }));

    const squads = squadsNoDialog();
    // Entrou: participação nova habilita todas as habilidades do expert.
    expect(membersOf(squads, "sq-novo")).toEqual([
      { expertId: "e2", skillIds: [] },
      { expertId: "e1", skillIds: ["s1", "s2"] },
    ]);
    // Saiu do antigo e, como era lead, o primeiro remanescente assume.
    expect(membersOf(squads, "sq-antigo")).toEqual([{ expertId: "e2", skillIds: [] }]);
    expect(leadOf(squads, "sq-antigo")).toBe("e2");
    // Não era membro e não passou a ser: o time volta idêntico.
    expect(membersOf(squads, "sq-alheio")).toEqual([{ expertId: "e2", skillIds: [] }]);
    expect(leadOf(squads, "sq-alheio")).toBe("e2");

    // Os campos do formulário vão pro expert.
    const experts = dump<Expert[]>("experts-explorer", "data-experts");
    expect(experts.find((e) => e.id === "e1")?.name).toBe("Nome novo");
    expect(held.toastSuccess).toHaveBeenCalledWith("Expert atualizado");
  });

  it("último membro saindo de um time onde era lead zera o leadId", async () => {
    const user = userEvent.setup();
    held.profiles = held.experts = [makeExpert("e1")];
    held.corpusSquads = [
      makeSquad("sq-solo", { leadId: "e1", members: [{ expertId: "e1", skillIds: [] }] }),
    ];
    held.expertForm = {
      name: "Nome e1",
      role: "Papel",
      description: "d",
      traits: [],
      knowledgeIds: [],
      squadIds: [],
    };

    await abrirEdicao(user, "e1");
    await user.click(screen.getByRole("button", { name: "salvar expert" }));

    const squads = squadsNoDialog();
    expect(membersOf(squads, "sq-solo")).toEqual([]);
    expect(leadOf(squads, "sq-solo")).toBe("");
  });

  it("sair de um time onde NÃO era lead preserva o lead", async () => {
    const user = userEvent.setup();
    held.profiles = held.experts = [makeExpert("e1"), makeExpert("e2")];
    held.corpusSquads = [
      makeSquad("sq-1", {
        leadId: "e2",
        members: [
          { expertId: "e2", skillIds: [] },
          { expertId: "e1", skillIds: [] },
        ],
      }),
    ];
    held.expertForm = {
      name: "Nome e1",
      role: "Papel",
      description: "d",
      traits: [],
      knowledgeIds: [],
      squadIds: [],
    };

    await abrirEdicao(user, "e1");
    await user.click(screen.getByRole("button", { name: "salvar expert" }));

    expect(leadOf(squadsNoDialog(), "sq-1")).toBe("e2");
  });

  it("o substantivo do form segue o kind do expert em edição", async () => {
    const user = userEvent.setup();
    held.profiles = held.experts = [makeExpert("e1", { kind: "stakeholder" }), makeExpert("e2")];
    renderLibrary("/canvas/library/profiles");

    await user.click(screen.getByRole("button", { name: "editar e1" }));
    expect(screen.getByTestId("expert-dialog")).toHaveAttribute("data-kind-noun", "stakeholder");

    await user.click(screen.getByRole("button", { name: "editar e2" }));
    expect(screen.getByTestId("expert-dialog")).toHaveAttribute("data-kind-noun", "expert");
  });
});

describe("LibraryView — excluir expert", () => {
  /* Ids `custom-*`: só perfil CRIADO PELO USUÁRIO expõe exclusão. Perfil vindo do
     corpus é read-only (a rota é GET-only, a ingestão é por script) — excluí-lo em
     memória sumiria da tela e voltaria no reload. Caso coberto logo abaixo. */
  async function prepararExclusao(user: ReturnType<typeof userEvent.setup>) {
    held.profiles = held.experts = [makeExpert("custom-e1"), makeExpert("custom-e2")];
    /* Nas DUAS coleções: o `ExpertFormDialog` oferece os times de `squads` (o seed) e é por
       ele que a participação é editada, enquanto a aba Squads mostra `librarySquads` (o
       corpus). Um cenário observável dos dois lados exige o time nos dois — é exatamente o
       espelhamento que o CRUD faz. */
    held.corpusSquads = held.squads = [
      makeSquad("sq-lead", {
        leadId: "custom-e1",
        members: [
          { expertId: "custom-e1", skillIds: [] },
          { expertId: "custom-e2", skillIds: [] },
        ],
      }),
      makeSquad("sq-outro", {
        leadId: "custom-e2",
        members: [{ expertId: "custom-e2", skillIds: [] }],
      }),
    ];
    renderLibrary("/canvas/library/profiles");
    await user.click(screen.getByRole("button", { name: "editar custom-e1" }));
  }

  it("perfil vindo do CORPUS não expõe exclusão", async () => {
    const user = userEvent.setup();
    held.profiles = [makeExpert("design-thinker")];
    renderLibrary("/canvas/library/profiles");

    await user.click(screen.getByRole("button", { name: "editar design-thinker" }));

    expect(screen.getByTestId("expert-dialog")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "excluir expert" })).not.toBeInTheDocument();
  });

  it("cancelar a confirmação não mexe em nada", async () => {
    const user = userEvent.setup();
    held.confirmResult = false;
    await prepararExclusao(user);

    await user.click(screen.getByRole("button", { name: "excluir expert" }));

    expect(screen.getByTestId("expert-dialog")).toBeInTheDocument();
    expect(membersOf(squadsNoDialog(), "sq-lead")).toHaveLength(2);
    expect(held.toastSuccess).not.toHaveBeenCalled();
  });

  it("confirmada, remove o expert do catálogo e dos times, promovendo o lead", async () => {
    const user = userEvent.setup();
    await prepararExclusao(user);

    await user.click(screen.getByRole("button", { name: "excluir expert" }));

    const experts = dump<Expert[]>("experts-explorer", "data-experts");
    expect(experts.map((e) => e.id)).toEqual(["custom-e2"]);
    expect(screen.queryByTestId("expert-dialog")).not.toBeInTheDocument();
    expect(held.toastSuccess).toHaveBeenCalledWith("Expert excluído");

    // O dialog fecha: os times viram observáveis pela vitrine.
    await user.click(screen.getByRole("button", { name: "Squads" }));
    const squads = dump<ExpertSquad[]>("squads-explorer", "data-squads");
    // Saiu do time e, como era lead, o primeiro remanescente assume.
    expect(membersOf(squads, "sq-lead")).toEqual([{ expertId: "custom-e2", skillIds: [] }]);
    expect(leadOf(squads, "sq-lead")).toBe("custom-e2");
    // Time onde não era membro nem lead: intacto.
    expect(membersOf(squads, "sq-outro")).toEqual([{ expertId: "custom-e2", skillIds: [] }]);
    expect(leadOf(squads, "sq-outro")).toBe("custom-e2");
  });

  it("limpa a seleção quando o expert excluído estava aberto no detalhe", async () => {
    const user = userEvent.setup();
    await prepararExclusao(user);
    await user.click(screen.getByRole("button", { name: "selecionar custom-e1" }));
    expect(dump<ExplorerSelection>("experts-explorer", "data-selection")).toEqual({
      kind: "expert",
      expertId: "custom-e1",
    });

    await user.click(screen.getByRole("button", { name: "editar custom-e1" }));
    await user.click(screen.getByRole("button", { name: "excluir expert" }));

    expect(dump<ExplorerSelection | null>("experts-explorer", "data-selection")).toBeNull();
  });

  it("preserva a seleção de OUTRO expert", async () => {
    const user = userEvent.setup();
    await prepararExclusao(user);
    await user.click(screen.getByRole("button", { name: "selecionar custom-e2" }));

    await user.click(screen.getByRole("button", { name: "editar custom-e1" }));
    await user.click(screen.getByRole("button", { name: "excluir expert" }));

    expect(dump<ExplorerSelection>("experts-explorer", "data-selection")).toEqual({
      kind: "expert",
      expertId: "custom-e2",
    });
  });

  it("sem expert em edição o dialog não expõe exclusão", () => {
    held.profiles = [makeExpert("e1")];
    renderLibrary("/canvas/library/profiles");
    expect(screen.queryByTestId("expert-dialog")).not.toBeInTheDocument();
  });
});

describe("LibraryView — a aba Perfis lê do corpus, a aba Times do catálogo", () => {
  /* Spec `library-perfis-do-crew-data`: as duas coleções são SEPARADAS de propósito.
     Unificá-las tiraria os membros dos squads "preview", cujos experts só existem no
     seed do mock (D-1). */

  it("Perfis lista os perfis do corpus, e nenhum expert exclusivo do seed", () => {
    held.profiles = [makeExpert("design-thinker"), makeExpert("cliente-usuario")];
    held.experts = [makeExpert("especialista-de-governanca-de-portfolio")];
    renderLibrary("/canvas/library/profiles");

    const ids = dump<Expert[]>("experts-explorer", "data-experts").map((e) => e.id);
    expect(ids).toEqual(["design-thinker", "cliente-usuario"]);
    expect(ids).not.toContain("especialista-de-governanca-de-portfolio");
  });

  it("Times continua resolvendo membros pelo catálogo — sem regressão", () => {
    held.profiles = [makeExpert("design-thinker")];
    held.experts = [
      makeExpert("especialista-de-governanca-de-portfolio"),
      makeExpert("design-thinker"),
    ];
    held.squads = [
      makeSquad("sq-preview", {
        members: [{ expertId: "especialista-de-governanca-de-portfolio", skillIds: [] }],
      }),
    ];
    renderLibrary("/canvas/library/squads");

    // O expert que só existe no seed continua chegando ao explorer de Times: é dele
    // que dependem os 12 squads "preview" da vitrine.
    expect(dump<string[]>("squads-explorer", "data-expert-ids")).toEqual([
      "especialista-de-governanca-de-portfolio",
      "design-thinker",
    ]);
  });

  it("perfil criado entra na aba Perfis E resolve no time marcado", async () => {
    const user = userEvent.setup();
    held.profiles = [makeExpert("design-thinker")];
    held.experts = [makeExpert("design-thinker")];
    // Nas duas coleções, pelo mesmo motivo do fixture de exclusão acima.
    held.corpusSquads = held.squads = [makeSquad("sq-1")];
    held.expertForm = {
      name: "Teste QA",
      role: "Papel",
      description: "d",
      traits: [],
      knowledgeIds: [],
      squadIds: ["sq-1"],
    };
    renderLibrary("/canvas/library/profiles");

    // O botão "+ Criar" é contextual à aba: só vira "Criar stakeholder" na aba dela.
    await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
    await user.click(screen.getByRole("button", { name: "Criar stakeholder" }));
    await user.click(screen.getByRole("button", { name: "salvar expert" }));

    // Aparece na aba Perfis (onde foi criado)...
    const perfis = dump<Expert[]>("experts-explorer", "data-experts");
    expect(perfis.map((e) => e.id)).toEqual(["design-thinker", "custom-teste-qa"]);
    expect(perfis.find((e) => e.id === "custom-teste-qa")?.kind).toBe("stakeholder");

    // ...e o time marcado consegue resolvê-lo na aba Times, que lê de `experts`.
    await user.click(screen.getByRole("button", { name: "Squads" }));
    expect(dump<string[]>("squads-explorer", "data-expert-ids")).toContain("custom-teste-qa");
    expect(
      membersOf(dump<ExpertSquad[]>("squads-explorer", "data-squads"), "sq-1"),
    ).toEqual([{ expertId: "custom-teste-qa", skillIds: [] }]);
  });

  it("id custom não colide com um perfil do corpus de mesmo nome", async () => {
    const user = userEvent.setup();
    // O corpus já tem `custom-teste-qa`: o próximo criado tem de virar `-2`, senão
    // editar um selecionaria o outro.
    held.profiles = [makeExpert("custom-teste-qa")];
    held.experts = [];
    held.expertForm = {
      name: "Teste QA",
      role: "Papel",
      description: "d",
      traits: [],
      knowledgeIds: [],
      squadIds: [],
    };
    renderLibrary("/canvas/library/profiles");

    await user.click(screen.getByRole("button", { name: "Criar expert" }));
    await user.click(screen.getByRole("button", { name: "salvar expert" }));

    expect(dump<Expert[]>("experts-explorer", "data-experts").map((e) => e.id)).toEqual([
      "custom-teste-qa",
      "custom-teste-qa-2",
    ]);
  });
});

describe("LibraryView — seleção por seção", () => {
  it("trocar de aba de perfis limpa a seleção", async () => {
    const user = userEvent.setup();
    held.profiles = [makeExpert("e1")];
    renderLibrary("/canvas/library/profiles");

    await user.click(screen.getByRole("button", { name: "selecionar e1" }));
    expect(dump<ExplorerSelection>("experts-explorer", "data-selection")).not.toBeNull();

    await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
    expect(dump<ExplorerSelection | null>("experts-explorer", "data-selection")).toBeNull();
  });

  it("onResetSelection do explorer limpa a seleção", async () => {
    const user = userEvent.setup();
    held.profiles = [makeExpert("e1")];
    renderLibrary("/canvas/library/profiles");

    await user.click(screen.getByRole("button", { name: "selecionar e1" }));
    await user.click(screen.getByRole("button", { name: "limpar seleção" }));
    expect(dump<ExplorerSelection | null>("experts-explorer", "data-selection")).toBeNull();
  });
});

describe("LibraryView — colapso do aside", () => {
  it("na home o aside entra aberto", () => {
    renderLibrary("/canvas/library");
    expect(screen.getByRole("button", { name: "Recolher painel" })).toBeInTheDocument();
  });

  it("abrir uma seção contrai o aside — o conteúdo ganha a largura lateral", () => {
    renderLibrary("/canvas/library/squads");
    expect(screen.getByRole("button", { name: "Expandir painel" })).toBeInTheDocument();
  });

  it("o chevron reexpande e recolhe manualmente", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/squads");

    await user.click(screen.getByRole("button", { name: "Expandir painel" }));
    const recolher = screen.getByRole("button", { name: "Recolher painel" });
    expect(recolher).toBeInTheDocument();

    await user.click(recolher);
    expect(screen.getByRole("button", { name: "Expandir painel" })).toBeInTheDocument();
  });
});

describe("LibraryView — a aba Squads lê do corpus", () => {
  /* Spec `library-squads-do-corpus`, D-1 revista em 2026-07-31: a aba lista SÓ os
     manifestos do corpus. Nenhum squad do seed entra — nem os `live` (substituídos pelo
     manifesto de mesmo `engineSlug`) nem os `preview` da vitrine comercial. */

  it("todo membro na tela resolve na pool — que é a UNIÃO das coleções", () => {
    /* Guarda do bug silencioso: `experts.find` devolve `undefined` para um membro fora da
       pool e o card fica vazio SEM erro. Três origens convivem: o agente do corpus, o
       orquestrador sintético (que não existe em nenhuma coleção) e o expert do seed, que é
       o que o form de criação oferece — por isso a pool não pode ser só uma delas. */
    held.experts = [makeExpert("expert-do-seed")];
    held.profiles = [makeExpert("agente-do-corpus")];
    held.orchestrators = [makeExpert("orch:innovation-crew-v3")];
    held.corpusSquads = [
      makeSquad("innovation-crew-v3", {
        leadId: "orch:innovation-crew-v3",
        members: [{ expertId: "agente-do-corpus", skillIds: ["frame-challenge"] }],
      }),
    ];
    renderLibrary({
      pathname: "/canvas/library/squads",
      state: {
        newSquad: makeSquad("sq-criado", {
          members: [{ expertId: "expert-do-seed", skillIds: [] }],
        }),
      },
    });

    const pool = dump<string[]>("squads-explorer", "data-expert-ids");
    expect(pool).toEqual(["expert-do-seed", "agente-do-corpus", "orch:innovation-crew-v3"]);

    const squads = dump<ExpertSquad[]>("squads-explorer", "data-squads");
    // Cada membro declarado resolve na pool — nenhum card fica vazio.
    for (const squad of squads) {
      for (const member of squad.members) expect(pool).toContain(member.expertId);
    }
    expect(leadOf(squads, "innovation-crew-v3")).toBe("orch:innovation-crew-v3");
  });

  it("o membro do corpus carrega as habilidades do corpus", () => {
    held.profiles = [makeExpert("agente-do-corpus")];
    held.corpusSquads = [
      makeSquad("innovation-crew-v3", {
        members: [{ expertId: "agente-do-corpus", skillIds: ["frame-challenge", "brainstorming"] }],
      }),
    ];
    renderLibrary("/canvas/library/squads");

    expect(
      membersOf(dump<ExpertSquad[]>("squads-explorer", "data-squads"), "innovation-crew-v3"),
    ).toEqual([{ expertId: "agente-do-corpus", skillIds: ["frame-challenge", "brainstorming"] }]);
  });

  it("squad criado pelo dialog aparece na aba onde o botão + Criar vive", async () => {
    const user = userEvent.setup();
    held.corpusSquads = [makeSquad("innovation-crew-v3")];
    renderLibrary("/canvas/library/squads");

    await user.click(screen.getByRole("button", { name: /Criar squad/ }));
    await user.click(screen.getByRole("button", { name: "salvar squad" }));

    const ids = dump<ExpertSquad[]>("squads-explorer", "data-squads").map((s) => s.id);
    expect(ids).toContain("custom-squad-do-dialog");
  });

  it("squad injetado por router state aparece, mesmo com o seed limpando o state", () => {
    /* O seed do catálogo zera `location.state`; o seed da biblioteca tem gatilho próprio.
       Sem capturar a injeção no primeiro render, o squad recém-criado sumiria da aba. */
    held.corpusSquads = [makeSquad("innovation-crew-v3")];
    renderLibrary({
      pathname: "/canvas/library/squads",
      state: { newSquad: makeSquad("sq-recem-criado") },
    });

    const ids = dump<ExpertSquad[]>("squads-explorer", "data-squads").map((s) => s.id);
    expect(ids).toEqual(["innovation-crew-v3", "sq-recem-criado"]);
  });

  it("rota do corpus sem dados: a aba fica vazia, sem cair no seed e sem crash", () => {
    /* Preencher com os times do seed daria a impressão de catálogo carregado quando o
       corpus não respondeu — o explorer tem empty state próprio para isso. */
    held.corpusSquads = [];
    held.squads = [makeSquad("squad-preview")];
    renderLibrary("/canvas/library/squads");

    expect(dump<ExpertSquad[]>("squads-explorer", "data-squads")).toEqual([]);
  });

  /* Spec `library-loading-requisicao-unica`, LLR-05: nas rotas da biblioteca o provider
     não lê squads — a coleção do seed sai da MESMA leitura da aba Squads. */
  it("Atividades lê as squads da mesma leitura da aba Squads, não do provider", () => {
    held.corpusSquads = [makeSquad("innovation-crew-v3")];
    held.squads = [makeSquad("squad-do-provider", { status: "live" })];
    renderLibrary("/canvas/library/sessions");

    expect(dump<string[]>("library-sessions", "data-squad-ids")).toEqual(["innovation-crew-v3"]);
  });
});

describe("LibraryView — seção Conhecimento", () => {
  it("a rota monta o explorer e o header troca as tabs pela busca", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/knowledge");

    expect(screen.getByTestId("knowledge-explorer")).toBeInTheDocument();
    // As tabs de Perfis não pertencem a esta seção.
    expect(screen.queryByRole("tab", { name: "Experts" })).not.toBeInTheDocument();

    const busca = screen.getByLabelText("Buscar na biblioteca");
    await user.type(busca, "lgpd");
    expect(screen.getByTestId("knowledge-explorer")).toHaveAttribute("data-query", "lgpd");
  });

  /* ⭐ O vínculo reverso tem de varrer as DUAS coleções de cada lado. A origem
     (aira-demo-febraban) varre só `squads`+`experts` porque lá o catálogo é um
     mock único; aqui `librarySquads` e `profiles` são o CORPUS — justamente o
     que a biblioteca mostra. Varrer só o seed esconderia todo vínculo real. */
  it("o 'Usado por' enxerga squads e perfis do corpus, não só o seed do mock", () => {
    held.squads = [makeSquad("sq-seed", { name: "Time do seed", knowledgeIds: ["doc-1"] })];
    held.corpusSquads = [
      makeSquad("sq-corpus", { name: "Time do corpus", knowledgeIds: ["doc-1"] }),
    ];
    held.profiles = [makeExpert("p1", { name: "Perfil do corpus", knowledgeIds: ["doc-1"] })];
    held.experts = [makeExpert("e1", { name: "Expert do seed", knowledgeIds: ["doc-1"] })];

    renderLibrary("/canvas/library/knowledge");

    const usedBy = dump<string[]>("knowledge-explorer", "data-used-by");
    expect(usedBy).toEqual(
      expect.arrayContaining([
        "Time do corpus",
        "Perfil do corpus",
        "Expert do seed",
      ]),
    );
  });

  /* ⭐ Varrer as duas coleções NÃO é concatená-las: o mesmo squad vive nas duas
     (`squad-opportunity-committee` é seed E corpus, com os mesmos `knowledgeIds`), e a
     concatenação crua rendia DOIS chips para a mesma entidade — com nomes distintos,
     porque as duas coleções o batizam diferente. O nome que vale é o do corpus, que é o
     que a aba Squads exibe. */
  it("squad presente nas duas coleções rende UM vínculo, com o nome do corpus", () => {
    held.squads = [
      makeSquad("squad-opportunity-committee", {
        name: "Ranking de oportunidades",
        knowledgeIds: ["doc-1"],
      }),
    ];
    held.corpusSquads = [
      makeSquad("squad-opportunity-committee", {
        name: "Comitê de Oportunidades",
        knowledgeIds: ["doc-1"],
      }),
    ];

    renderLibrary("/canvas/library/knowledge");

    expect(dump<string[]>("knowledge-explorer", "data-used-by")).toEqual([
      "Comitê de Oportunidades",
    ]);
  });

  /* O rótulo é o que o chip mostra E a `key` do `.map` no KnowledgeDocPanel: dois nomes
     iguais seriam ruído visual e duplicate key, ainda que de entidades distintas. */
  it("entidades distintas de mesmo nome rendem um único vínculo", () => {
    held.squads = [makeSquad("sq-1", { name: "Comitê", knowledgeIds: ["doc-1"] })];
    held.corpusSquads = [makeSquad("sq-2", { name: "Comitê", knowledgeIds: ["doc-1"] })];
    held.experts = [makeExpert("e1", { name: "Comitê", knowledgeIds: ["doc-1"] })];

    renderLibrary("/canvas/library/knowledge");

    expect(dump<string[]>("knowledge-explorer", "data-used-by")).toEqual(["Comitê"]);
  });

  it("doc sem vínculo não lista ninguém", () => {
    held.squads = [makeSquad("sq-1", { knowledgeIds: ["outro-doc"] })];
    renderLibrary("/canvas/library/knowledge");
    expect(dump<string[]>("knowledge-explorer", "data-used-by")).toEqual([]);
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   Apresentação do perfil do corpus (avatar, traços, grupo).

   O corpus modela identidade, descrição e habilidades — avatar/traços/grupo vêm
   da vitrine (`crew.experts`), e o backend só os junta quando a consulta
   acontece. Em `CREW_CORPUS_SOURCE=files` ela NÃO acontece, e o perfil chega sem
   esses campos. Como o perfil do corpus sobrescreve o expert homônimo do seed,
   o card perdia a ilustração de corpo inteiro e caía no DiceBear.
   ───────────────────────────────────────────────────────────────────────────── */

describe("LibraryView — perfil do corpus completado pelo seed", () => {
  /** Perfil como chega em `files`: sem avatar, sem grupo, traços vazios. */
  const perfilSemVitrine = (id: string) =>
    makeExpert(id, {
      name: "Nome do corpus",
      description: "Descrição do corpus",
      traits: [],
      group: undefined,
      avatarUrl: undefined,
    });

  /** Expert do seed: tem a ilustração e os badges. */
  const seedComVitrine = (id: string) =>
    makeExpert(id, {
      name: "Nome do seed",
      traits: ["Facilitação", "Síntese"],
      group: "Design",
      avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-007-avatar.webp",
    });

  it("⭐ o expert de Times mantém avatar, grupo e traços do seed", () => {
    held.experts = [seedComVitrine("design-thinker")];
    held.profiles = [perfilSemVitrine("design-thinker")];
    renderLibrary("/canvas/library/squads");

    const pool = dump<Expert[]>("squads-explorer", "data-experts");
    const expert = pool.find((e) => e.id === "design-thinker");

    // É ESTE campo que decide entre a ilustração de corpo inteiro e o DiceBear:
    // `expertBodySrc` devolve null sem `avatarUrl` e o card encolhe num círculo.
    expect(expert?.avatarUrl).toBe(
      "/assets/experts-aira-squad/webp/avatars/m-007-avatar.webp",
    );
    expect(expert?.group).toBe("Design");
    expect(expert?.traits).toEqual(["Facilitação", "Síntese"]);
    // O corpus segue sendo a fonte de verdade da identidade.
    expect(expert?.name).toBe("Nome do corpus");
  });

  it("⭐ a aba Perfis também recebe o avatar do seed", () => {
    held.experts = [seedComVitrine("design-thinker")];
    held.profiles = [perfilSemVitrine("design-thinker")];
    renderLibrary("/canvas/library/profiles");

    const [perfil] = dump<Expert[]>("experts-explorer", "data-experts");
    expect(perfil.avatarUrl).toBe(
      "/assets/experts-aira-squad/webp/avatars/m-007-avatar.webp",
    );
    expect(perfil.group).toBe("Design");
    expect(perfil.traits).toEqual(["Facilitação", "Síntese"]);
    // O corpus segue vencendo no que ele modela.
    expect(perfil.name).toBe("Nome do corpus");
    expect(perfil.description).toBe("Descrição do corpus");
  });

  it("o que o corpus TEM não é sobrescrito pelo seed", () => {
    held.experts = [seedComVitrine("design-thinker")];
    held.profiles = [
      makeExpert("design-thinker", {
        traits: ["Do corpus"],
        group: "Estratégia",
        avatarUrl: "/assets/do-corpus.webp",
      }),
    ];
    renderLibrary("/canvas/library/profiles");

    const [perfil] = dump<Expert[]>("experts-explorer", "data-experts");
    expect(perfil.avatarUrl).toBe("/assets/do-corpus.webp");
    expect(perfil.group).toBe("Estratégia");
    expect(perfil.traits).toEqual(["Do corpus"]);
  });

  it("perfil sem homônimo no seed passa intacto (não inventa avatar)", () => {
    held.experts = [seedComVitrine("outro-expert")];
    held.profiles = [perfilSemVitrine("agente-so-do-corpus")];
    renderLibrary("/canvas/library/profiles");

    const [perfil] = dump<Expert[]>("experts-explorer", "data-experts");
    expect(perfil.id).toBe("agente-so-do-corpus");
    expect(perfil.avatarUrl).toBeUndefined();
  });

  it("a aba Perfis segue listando só os agentes do corpus", () => {
    held.experts = [seedComVitrine("a"), seedComVitrine("b"), seedComVitrine("c")];
    held.profiles = [perfilSemVitrine("a")];
    renderLibrary("/canvas/library/profiles");

    // O preenchimento completa quem existe; não acrescenta ninguém.
    expect(dump<Expert[]>("experts-explorer", "data-experts")).toHaveLength(1);
  });
});

/* ── Curadoria do acervo restrita ao mjv-admin ───────────────────────────────
   O acervo da biblioteca é da PLATAFORMA: squads e perfis vêm do corpus curado
   pela MJV e o conhecimento é material de referência compartilhado. Criar e
   enviar é do mjv-admin; o resto da tela (navegar, buscar, abrir detalhe) segue
   igual para todo mundo — é o que o segundo bloco de casos garante. */
describe("LibraryView — curadoria só para o mjv-admin", () => {
  beforeEach(() => {
    held.canCurate = false;
  });

  it("Squads: sem 'Criar squad'", () => {
    renderLibrary("/canvas/library/squads");
    expect(screen.queryByRole("button", { name: /criar squad/i })).not.toBeInTheDocument();
  });

  /* As TRÊS sub-abas, e não só Experts: é o mesmo botão do mesmo header trocando
     de rótulo. Restringir uma só faria o botão piscar ao navegar entre elas. */
  it("Perfis: sem botão de criação em nenhuma das três sub-abas", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/profiles");

    expect(screen.queryByRole("button", { name: /criar expert/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
    expect(
      screen.queryByRole("button", { name: /criar stakeholder/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /personas sintéticas/i }));
    expect(screen.queryByRole("button", { name: /criar persona/i })).not.toBeInTheDocument();
  });

  it("Conhecimento: sem 'Enviar arquivo' no header, e o explorer recebe canUpload=false", () => {
    renderLibrary("/canvas/library/knowledge");

    expect(screen.queryByRole("button", { name: /enviar arquivo/i })).not.toBeInTheDocument();
    /* O explorer tem as outras duas portas (menu de contexto e arrastar-e-soltar).
       Esconder só o botão do header seria cosmético — por isso o gate desce por
       prop, e é a suíte do KnowledgeExplorer que prova o efeito dela. */
    expect(screen.getByTestId("knowledge-explorer")).toHaveAttribute("data-can-upload", "nao");
  });

  it("o resto da biblioteca continua de pé: navegação, busca e leitura", async () => {
    const user = userEvent.setup();
    held.corpusSquads = [makeSquad("sq-1")];
    renderLibrary("/canvas/library/knowledge");

    // Busca: não é curadoria, fica para todos os papéis.
    const busca = screen.getByLabelText("Buscar na biblioteca");
    await user.type(busca, "lgpd");
    expect(screen.getByTestId("knowledge-explorer")).toHaveAttribute("data-query", "lgpd");

    // Aside e conteúdo das outras seções seguem acessíveis.
    const aside = screen.getByRole("complementary");
    await user.click(within(aside).getByRole("button", { name: "Squads" }));
    expect(path()).toBe("/canvas/library/squads");
  });
});

describe("LibraryView — curadoria liberada ao mjv-admin", () => {
  it("os três pontos de curadoria aparecem", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/squads");
    expect(screen.getByRole("button", { name: /criar squad/i })).toBeInTheDocument();

    const aside = screen.getByRole("complementary");
    await user.click(within(aside).getByRole("button", { name: "Perfis" }));
    expect(screen.getByRole("button", { name: /criar expert/i })).toBeInTheDocument();

    await user.click(within(aside).getByRole("button", { name: "Conhecimento" }));
    expect(screen.getByRole("button", { name: /enviar arquivo/i })).toBeInTheDocument();
    expect(screen.getByTestId("knowledge-explorer")).toHaveAttribute("data-can-upload", "sim");
  });
});

/* ── Integração: a aba Squads com o adapter real do catálogo ─────────────────
   Todo o resto desta suíte roda com fixtures. Aqui o adapter é o real, então o que
   se mede é o caminho inteiro: requisição → adapter → estado da tela → explorer. */
describe("LibraryView — aba Squads alimentada pelo catálogo (/squad/v1/catalog/squads)", () => {
  beforeEach(() => {
    held.adapterReal = true;
  });

  it("entrega TODAS as squads da requisição à vitrine, na ordem da API", () => {
    held.squads = [
      makeSquad("sprint", { status: "live" }),
      makeSquad("comite", { status: "live" }),
      makeSquad("painel", { status: "live" }),
    ];
    renderLibrary("/canvas/library/squads");
    expect(dump<ExpertSquad[]>("squads-explorer", "data-squads").map((s) => s.id)).toEqual([
      "sprint",
      "comite",
      "painel",
    ]);
  });

  it("os membros de cada squad resolvem na pool pelos perfis do catálogo", () => {
    held.profiles = [makeExpert("analista")];
    held.squads = [
      makeSquad("sprint", { status: "live", members: [{ expertId: "analista", skillIds: [] }] }),
    ];
    renderLibrary("/canvas/library/squads");
    expect(dump<string[]>("squads-explorer", "data-expert-ids")).toContain("analista");
  });
});

/* Spec `library-recarrega-ao-entrar`: as rotas `/canvas/library/*` são o mesmo `LibraryView`,
   que não remonta ao trocar de seção. Cada entrada em Squads/Perfis muda a chave do `useFetch`
   da seção (o `entryKey` que o hook recebe) — é isso que faz a requisição sair de novo. */
describe("LibraryView — recarrega a lista ao entrar na seção", () => {
  const lastKey = (keys: Array<number | undefined>) => keys[keys.length - 1];

  it("montar direto em Squads não duplica a requisição: a chave nasce 0", () => {
    renderLibrary("/canvas/library/squads");
    expect(new Set(held.squadsKeys)).toEqual(new Set([0]));
    expect(new Set(held.profilesKeys)).toEqual(new Set([0]));
  });

  it("LRE-01: voltar a Squads por qualquer seção do aside muda a chave de Squads", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library/squads");

    let esperado = 0;
    for (const label of ["Perfis", "Conhecimento", "Sessões"]) {
      await user.click(screen.getByRole("button", { name: label }));
      await user.click(screen.getByRole("button", { name: "Squads" }));
      esperado += 1;
      expect(lastKey(held.squadsKeys)).toBe(esperado);
    }
  });

  it("LRE-02: cada entrada em Perfis muda a chave de Perfis, e só a dela", async () => {
    const user = userEvent.setup();
    renderLibrary("/canvas/library");

    await user.click(screen.getByRole("button", { name: "Perfis" }));
    expect(lastKey(held.profilesKeys)).toBe(1);
    await user.click(screen.getByRole("button", { name: "Sessões" }));
    await user.click(screen.getByRole("button", { name: "Perfis" }));
    expect(lastKey(held.profilesKeys)).toBe(2);
    expect(lastKey(held.squadsKeys)).toBe(0);
  });

  it("a lista nova substitui a antiga ao voltar a Squads, sem perder o criado em memória", async () => {
    const user = userEvent.setup();
    held.corpusSquads = [makeSquad("antiga")];
    renderLibrary("/canvas/library/squads");
    await user.click(screen.getByRole("button", { name: /Criar squad/ }));
    await user.click(screen.getByRole("button", { name: "salvar squad" }));

    await user.click(screen.getByRole("button", { name: "Perfis" }));
    held.corpusSquads = [makeSquad("nova")];
    await user.click(screen.getByRole("button", { name: "Squads" }));

    const ids = dump<ExpertSquad[]>("squads-explorer", "data-squads").map((s) => s.id);
    expect(ids).toEqual(["nova", "custom-squad-do-dialog"]);
  });

  it("a lista nova de Perfis substitui a antiga, sem perder o perfil criado em memória", async () => {
    const user = userEvent.setup();
    held.profiles = [makeExpert("perfil-antigo")];
    renderLibrary("/canvas/library/profiles");
    expect(dump<Expert[]>("experts-explorer", "data-experts").map((e) => e.id)).toEqual([
      "perfil-antigo",
    ]);

    await user.click(screen.getByRole("button", { name: "Squads" }));
    held.profiles = [makeExpert("perfil-novo")];
    await user.click(screen.getByRole("button", { name: "Perfis" }));

    expect(dump<Expert[]>("experts-explorer", "data-experts").map((e) => e.id)).toEqual([
      "perfil-novo",
    ]);
  });

  it("enquanto a releitura carrega, a aba mostra o loading no lugar da lista", async () => {
    const user = userEvent.setup();
    held.corpusSquads = [makeSquad("antiga")];
    renderLibrary("/canvas/library/squads");

    await user.click(screen.getByRole("button", { name: "Perfis" }));
    held.corpusSquadsLoading = true;
    await user.click(screen.getByRole("button", { name: "Squads" }));

    expect(screen.getByRole("status")).toHaveTextContent("Carregando squads…");
    expect(screen.queryByTestId("squads-explorer")).not.toBeInTheDocument();
  });
});

/* Spec `library-loading-requisicao-unica` (LLR-01..03): cada seção espera a leitura dela. */
describe("LibraryView — loading por seção", () => {
  it("LLR-01: Squads mostra o loading até a lista de squads chegar", () => {
    held.corpusSquadsLoading = true;
    const { rerender } = renderLibrary("/canvas/library/squads");
    expect(screen.getByRole("status")).toHaveTextContent("Carregando squads…");
    expect(screen.queryByTestId("squads-explorer")).not.toBeInTheDocument();

    held.corpusSquadsLoading = false;
    held.corpusSquads = [makeSquad("sq-1")];
    rerender(libraryTree("/canvas/library/squads"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(dump<ExpertSquad[]>("squads-explorer", "data-squads").map((s) => s.id)).toEqual(["sq-1"]);
  });

  it("LLR-02: Perfis mostra o loading até a lista de perfis chegar — e só espera a dela", () => {
    held.profilesLoading = true;
    renderLibrary("/canvas/library/profiles");
    expect(screen.getByRole("status")).toHaveTextContent("Carregando perfis…");
    expect(screen.queryByTestId("experts-explorer")).not.toBeInTheDocument();
  });

  it("Squads não espera a lista de perfis", () => {
    held.profilesLoading = true;
    renderLibrary("/canvas/library/squads");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByTestId("squads-explorer")).toBeInTheDocument();
  });

  it.each([
    ["squads", true, false],
    ["perfis", false, true],
  ])("LLR-03: Conhecimento espera a lista de %s (fonte do 'Usado por')", (_, squads, perfis) => {
    held.corpusSquadsLoading = squads;
    held.profilesLoading = perfis;
    renderLibrary("/canvas/library/knowledge");
    expect(screen.getByRole("status")).toHaveTextContent("Carregando conhecimento…");
    expect(screen.queryByTestId("knowledge-explorer")).not.toBeInTheDocument();
  });
});
