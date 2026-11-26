import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { PersonaProfile } from "./types";

/* ── Estado mutável compartilhado com os mocks ─────────── */
// `vi.hoisted` é obrigatório: as factories de `vi.mock` sobem para o topo do
// módulo e rodam antes de qualquer `const` do corpo do arquivo.
const h = vi.hoisted(() => ({
  isMobile: false,
  review: null as { groups: { id: string; label: string; description?: string }[] } | null,
  personas: [] as unknown[],
  loadingPersonas: false,
  setReview: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("react-router", () => ({ useNavigate: () => h.navigate }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@aira/ui/components/use-mobile", () => ({ useIsMobile: () => h.isMobile }));
vi.mock("@/providers/ReviewContext", () => ({
  useReview: () => ({ review: h.review, setReview: h.setReview }),
}));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok" }) }));
// A view usa só `useTenantScope` (escopo de cliente das mutações). Os demais
// exports ficam REAIS — um mock parcial deste módulo quebraria quem importa
// `useTenant`/`TenantProvider` da mesma árvore.
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return {
    ...actual,
    useTenantScope: () => ({
      deferred: false,
      customerHeaders: { "x-customer-id": "c1" },
      scopeKey: "c1",
    }),
  };
});

vi.mock("@/providers/PersonaGruposProvider", () => ({
  usePersonaGruposContext: () => ({ grupos: [] }),
}));
vi.mock("@/features/synthetic-users/hooks/use-personas", () => ({
  usePersonas: () => ({
    personas: h.personas,
    loading: h.loadingPersonas,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/features/synthetic-users/services/personas-api", () => ({
  personasApi: {
    updateGrupoBulk: vi.fn(() => Promise.resolve()),
    deletePersonaBulk: vi.fn(() => Promise.resolve()),
    deletePersona: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock("@/hooks/use-persona-editing", () => ({ usePersonaEditing: () => ({}) }));
// Avatar real usa @dicebear (svg data-uri pesado) — irrelevante para os ramos
// exercitados aqui.
vi.mock("@/lib/avatar", () => ({ generateAvatar: () => "avatar.svg" }));
// Modais: fora do escopo do callback de render de grupos.
vi.mock("@/features/synthetic-users/components/PersonaExplorerModal", () => ({
  PersonaExplorerModal: () => null,
}));
vi.mock("@/components/shared/PersonaEditModal", () => ({ PersonaEditModal: () => null }));
vi.mock("@/components/shared/PersonaSectionEditModal", () => ({
  PersonaSectionEditModal: () => null,
}));
vi.mock("@/components/shared/PersonaDeleteDialogs", () => ({
  PersonaDeleteDialogs: () => null,
}));
vi.mock("./components/GroupQuestionsModal", () => ({ GroupQuestionsModal: () => null }));

import { UsersView } from "./UsersView";

/* ── Helpers ──────────────────────────────────────────── */

const persona = (
  over: Partial<PersonaProfile> & { id: string; nome: string },
): PersonaProfile => ({
  idade: 30,
  sexo: "Feminino",
  classe: "B",
  escolaridade: "Superior",
  estadoCivil: "Solteira",
  filhos: 0,
  profissao: "Designer",
  cidade: "São Paulo",
  resumo: "resumo",
  bairro: "Centro",
  cargo: "Pleno",
  rendaFamiliar: "R$ 5.000",
  idadeFilhos: "",
  narrativa: {},
  personalidade: {
    ocean: {
      openness: 1,
      conscientiousness: 1,
      extraversion: 1,
      agreeableness: 1,
      neuroticism: 1,
    },
  },
  axiomas: {},
  conhecimento: { pontos: [] },
  ...over,
});

/** DataTransfer sintético: jsdom não constrói o nativo. */
function fakeDataTransfer() {
  const store: Record<string, string> = {};
  return {
    effectAllowed: "",
    dropEffect: "",
    setData: (k: string, v: string) => {
      store[k] = v;
    },
    getData: (k: string) => store[k] ?? "",
  };
}

const section = (container: HTMLElement, groupId: string) =>
  container.querySelector<HTMLElement>(`#group-section-${groupId}`)!;

const cardsIn = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLElement>('[data-slot="item-card"]'));

const cardNamed = (container: HTMLElement, nome: string) =>
  cardsIn(container).find((c) => within(c).queryByText(nome))!;

beforeEach(() => {
  h.isMobile = false;
  h.loadingPersonas = false;
  h.review = null;
  h.personas = [];
  h.setReview.mockClear();
  h.navigate.mockClear();
});

/* ── Suites ───────────────────────────────────────────── */

describe("UsersView — render de grupos", () => {
  it("grupo único: lista as personas, sem drag-and-drop", () => {
    h.review = { groups: [{ id: "g1", label: "Grupo A" }] };
    h.personas = [
      persona({ id: "p1", nome: "Ana Souza" }),
      persona({ id: "p2", nome: "Bruno Lima" }),
    ];

    const { container } = render(<UsersView />);

    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument(); // "2 perfis selecionados"
    // hasMultipleGroups = false → nenhum card arrastável
    for (const card of cardsIn(container)) {
      expect(card).not.toHaveAttribute("draggable", "true");
    }
  });

  it("desktop + múltiplos grupos: cards arrastáveis e grupo vazio pede arraste", () => {
    h.review = {
      groups: [
        { id: "g1", label: "Grupo A" },
        { id: "g2", label: "Grupo B" },
      ],
    };
    h.personas = [
      persona({ id: "p1", nome: "Ana Souza", clusterId: "g1" }),
      persona({ id: "p2", nome: "Bruno Lima", clusterId: "g1" }),
    ];

    const { container } = render(<UsersView />);

    expect(cardsIn(section(container, "g1"))).toHaveLength(2);
    expect(cardsIn(section(container, "g2"))).toHaveLength(0);
    expect(screen.getByText("Arraste personas para este grupo")).toBeInTheDocument();
    expect(cardNamed(container, "Ana Souza")).toHaveAttribute("draggable", "true");
  });

  it("mobile + múltiplos grupos: sem drag, empty state orienta usar o desktop", () => {
    h.isMobile = true;
    h.review = {
      groups: [
        { id: "g1", label: "Grupo A" },
        { id: "g2", label: "Grupo B" },
      ],
    };
    h.personas = [persona({ id: "p1", nome: "Ana Souza", clusterId: "g1" })];

    const { container } = render(<UsersView />);

    expect(
      screen.getByText("Use o desktop para reorganizar personas entre grupos"),
    ).toBeInTheDocument();
    expect(cardNamed(container, "Ana Souza")).not.toHaveAttribute("draggable", "true");
  });

  it("exibe skeletons enquanto as personas do grupo ativo carregam", () => {
    h.review = { groups: [{ id: "g1", label: "Grupo A" }] };
    h.loadingPersonas = true;
    h.personas = [];

    const { container } = render(<UsersView />);

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(screen.queryByText("Grupo A")).not.toBeInTheDocument();
  });
});

describe("UsersView — drag-and-drop entre grupos", () => {
  const setupTwoGroups = () => {
    h.review = {
      groups: [
        { id: "g1", label: "Grupo A" },
        { id: "g2", label: "Grupo B" },
      ],
    };
    h.personas = [
      persona({ id: "p1", nome: "Ana Souza", clusterId: "g1" }),
      persona({ id: "p2", nome: "Bruno Lima", clusterId: "g1" }),
    ];
    return render(<UsersView />);
  };

  it("dragOver destaca o grupo alvo e dragLeave remove o destaque", () => {
    const { container } = setupTwoGroups();
    const target = section(container, "g2");

    fireEvent.dragOver(target, { dataTransfer: fakeDataTransfer() });
    expect(target.className).toContain("border-primary/40");

    fireEvent.dragLeave(target, { relatedTarget: document.body });
    expect(target.className).not.toContain("border-primary/40");
  });

  it("soltar uma persona no outro grupo a move de seção", () => {
    const { container } = setupTwoGroups();
    const dt = fakeDataTransfer();

    fireEvent.dragStart(cardNamed(container, "Ana Souza"), { dataTransfer: dt });
    fireEvent.drop(section(container, "g2"), { dataTransfer: dt });

    expect(within(section(container, "g2")).getByText("Ana Souza")).toBeInTheDocument();
    expect(cardsIn(section(container, "g1"))).toHaveLength(1);
  });

  it("soltar no mesmo grupo de origem não altera nada", () => {
    const { container } = setupTwoGroups();
    const dt = fakeDataTransfer();

    fireEvent.dragStart(cardNamed(container, "Ana Souza"), { dataTransfer: dt });
    fireEvent.drop(section(container, "g1"), { dataTransfer: dt });

    expect(cardsIn(section(container, "g1"))).toHaveLength(2);
    expect(cardsIn(section(container, "g2"))).toHaveLength(0);
  });

  it("payload de drag inválido é ignorado sem quebrar a tela", () => {
    const { container } = setupTwoGroups();
    const dt = fakeDataTransfer();
    dt.setData("text/plain", "não-é-json");

    fireEvent.drop(section(container, "g2"), { dataTransfer: dt });

    expect(cardsIn(section(container, "g1"))).toHaveLength(2);
  });
});

describe("UsersView — seleção de personas", () => {
  it("desmarcar o checkbox de um card reduz o contador do header", async () => {
    const user = userEvent.setup();
    h.review = { groups: [{ id: "g1", label: "Grupo A" }] };
    h.personas = [
      persona({ id: "p1", nome: "Ana Souza" }),
      persona({ id: "p2", nome: "Bruno Lima" }),
    ];

    const { container } = render(<UsersView />);
    expect(screen.getByText("2")).toBeInTheDocument();

    await user.click(within(cardNamed(container, "Ana Souza")).getByRole("checkbox"));

    expect(screen.getByText("1")).toBeInTheDocument();
  });
});
