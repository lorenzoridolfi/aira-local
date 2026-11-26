import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ReviewAttributesView } from "./ReviewAttributesView";
import {
  ReviewProvider,
  useReview,
  type ReviewState,
} from "@/providers/ReviewContext";

// useNavigate é espionado; demais exports do react-router (MemoryRouter) reais.
const navigateMock = vi.fn();
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => navigateMock };
});

// A view usa useAuth só para o accessToken (consumido em ações); mockamos o hook.
vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return { ...actual, useAuth: () => ({ accessToken: "test-token" }) };
});

// Idem para o escopo de cliente: só `useTenantScope` é substituído, o resto do
// módulo fica real (um mock parcial quebraria quem importa `useTenant`).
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


// Probe que expõe o `review` global do Context no DOM para asserir reset.
function ReviewProbe() {
  const { review } = useReview();
  return <div data-testid="review-name">{review?.name ?? "__null__"}</div>;
}

const populatedReview: ReviewState = {
  name: "Grupo Antigo",
  descricao: "desc antiga",
  objetivos: "obj antigo",
  participantes: 7,
  contextoProduto: "contexto antigo",
  audience: "b2b",
  groups: [{ id: "g-old", label: "Grupo Antigo", tags: ["tag-antiga"] }],
  phase: "attributes",
};

function renderView(startAt: "briefing" | "attributes", initialReview: ReviewState | null) {
  return render(
    <MemoryRouter initialEntries={["/personas/briefing"]}>
      <ReviewProvider initialReview={initialReview}>
        <ReviewProbe />
        <ReviewAttributesView descricao="" objetivos="" startAt={startAt} />
      </ReviewProvider>
    </MemoryRouter>,
  );
}

describe("ReviewAttributesView — reset no create-new", () => {
  it("abre o formulário em branco mesmo com review populado na sessão", () => {
    renderView("briefing", populatedReview);

    // Campo "Nome do grupo" não herda o nome do grupo anterior.
    const nameInput = screen.getByPlaceholderText(
      "Ex: Jovens Urbanos, Profissionais Sênior, Mães 30+",
    ) as HTMLInputElement;
    expect(nameInput.value).toBe("");
  });

  it("descarta o review global ao montar no fluxo create-new (startAt=briefing)", () => {
    renderView("briefing", populatedReview);

    expect(screen.getByTestId("review-name").textContent).toBe("__null__");
  });

  it("não descarta o review no fluxo de edição (startAt!=briefing)", () => {
    renderView("attributes", populatedReview);

    expect(screen.getByTestId("review-name").textContent).toBe("Grupo Antigo");
  });
});
