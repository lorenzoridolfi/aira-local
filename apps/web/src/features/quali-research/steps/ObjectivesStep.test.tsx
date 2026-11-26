import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GroupObjective } from "@/providers/ReviewContext";
import { ObjectivesStep } from "./ObjectivesStep";
import { OBJECTIVE_SUGGESTIONS, objectivePrompt } from "../objective-suggestions";

const setReviewMock = vi.fn();
let objectives: GroupObjective[] = [];
let isDemoFebraban = false;

vi.mock("@/providers/ReviewContext", () => ({
  useReview: () => ({
    review: { groupObjectives: objectives, template: undefined },
    setReview: setReviewMock,
  }),
}));

// O menu de questionários salvos só busca ao abrir; aqui basta o que ele lê no render.
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "t" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: "c1" }) }));

/**
 * O gate do perfil é mockado AQUI porque o que este arquivo prova é a fiação
 * (aparece/não aparece, e qual grupo recebe o texto). O risco de verdade da
 * flag — a chave cair no `DEFAULT_ON` e ligar o demo para todo mundo — é
 * coberto por `providers/demo-profile.test.tsx`, que monta os providers reais.
 */
vi.mock("@/providers/demo-profile", () => ({
  useIsDemoFebraban: () => isDemoFebraban,
}));

function setObjectives(next: GroupObjective[]) {
  objectives = next;
}

afterEach(() => {
  vi.clearAllMocks();
  objectives = [];
  isDemoFebraban = false;
});

/** Pega o botão do header desktop (primeiro "Criar questionário"). */
function getButton() {
  return screen.getAllByRole("button", { name: /criar questionário/i })[0];
}

describe("ObjectivesStep — estado do botão Criar questionário", () => {
  it("desabilita quando os objetivos não estão preenchidos", () => {
    setObjectives([{ groupId: "g1", nome: "Grupo 1", objetivo: "" }]);
    render(<ObjectivesStep onRun={vi.fn()} isProcessing={false} />);
    expect(getButton()).toBeDisabled();
  });

  it("habilita quando todos os objetivos estão preenchidos", () => {
    setObjectives([{ groupId: "g1", nome: "Grupo 1", objetivo: "Investigar" }]);
    render(<ObjectivesStep onRun={vi.fn()} isProcessing={false} />);
    expect(getButton()).toBeEnabled();
  });

  it("fica em loading e desabilitado durante a geração (isGenerating)", () => {
    setObjectives([{ groupId: "g1", nome: "Grupo 1", objetivo: "Investigar" }]);
    render(
      <ObjectivesStep onRun={vi.fn()} isProcessing={false} isGenerating />,
    );
    const btn = screen.getAllByRole("button", { name: /criando questionário…/i })[0];
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
  });

  it("durante a geração diz 'Criando questionário…' no desktop e no mobile", () => {
    setObjectives([{ groupId: "g1", nome: "Grupo 1", objetivo: "Investigar" }]);
    render(<ObjectivesStep onRun={vi.fn()} isProcessing={false} isGenerating />);
    expect(screen.getAllByRole("button", { name: /criando questionário…/i })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^criar questionário$/i })).not.toBeInTheDocument();
  });

  it("'Usar questionário salvo' só desabilita, sem spinner", () => {
    setObjectives([{ groupId: "g1", nome: "Grupo 1", objetivo: "Investigar" }]);
    render(
      <ObjectivesStep onRun={vi.fn()} isProcessing={false} isGenerating onUsarSalvo={vi.fn()} />,
    );
    const salvo = screen.getByRole("button", { name: /questionário salvo/i });
    expect(salvo).toBeDisabled();
    expect(salvo).not.toHaveAttribute("aria-busy");
  });

  it("fora do processamento volta a 'Criar questionário'", () => {
    setObjectives([{ groupId: "g1", nome: "Grupo 1", objetivo: "Investigar" }]);
    render(<ObjectivesStep onRun={vi.fn()} isProcessing={false} />);
    expect(screen.getAllByRole("button", { name: /^criar questionário$/i })).toHaveLength(2);
  });
});

describe("ObjectivesStep — sugestão de objetivo (perfil demo-febraban)", () => {
  const SUGESTAO = OBJECTIVE_SUGGESTIONS[0];

  /** Objetivos JÁ preenchidos e distinguíveis entre si: com dois grupos vazios
      não daria para separar "preencheu o grupo certo" de "preencheu qualquer
      um", e sem texto prévio não se prova que o card SUBSTITUI o conteúdo. */
  function doisGrupos(): GroupObjective[] {
    return [
      { groupId: "g1", nome: "Clientes PF", objetivo: "texto anterior do grupo 1" },
      { groupId: "g2", nome: "PMEs", objetivo: "texto anterior do grupo 2" },
    ];
  }

  it("perfil desligado: não renderiza o gatilho de sugestão", () => {
    setObjectives(doisGrupos());
    render(<ObjectivesStep onRun={vi.fn()} isProcessing={false} />);

    expect(screen.queryByRole("button", { name: /me sugira um objetivo/i })).toBeNull();
  });

  it("perfil ligado: um gatilho por grupo, fechado", () => {
    isDemoFebraban = true;
    setObjectives(doisGrupos());
    render(<ObjectivesStep onRun={vi.fn()} isProcessing={false} />);

    expect(screen.getAllByRole("button", { name: /me sugira um objetivo/i })).toHaveLength(2);
    expect(screen.queryByText(SUGESTAO.title)).toBeNull();
  });

  it("o card preenche o objetivo do grupo tocado e não altera os demais", () => {
    isDemoFebraban = true;
    setObjectives(doisGrupos());
    render(<ObjectivesStep onRun={vi.fn()} isProcessing={false} />);

    // Abre o gatilho do SEGUNDO grupo — o primeiro é o alvo fácil de acertar
    // por acidente.
    fireEvent.click(screen.getAllByRole("button", { name: /me sugira um objetivo/i })[1]);
    fireEvent.click(screen.getByText(SUGESTAO.title));

    expect(setReviewMock).toHaveBeenCalledTimes(1);
    expect(setReviewMock.mock.calls[0][0].groupObjectives).toEqual([
      { groupId: "g1", nome: "Clientes PF", objetivo: "texto anterior do grupo 1" },
      { groupId: "g2", nome: "PMEs", objetivo: objectivePrompt(SUGESTAO) },
    ]);
  });

  it("o card não dispara a criação do questionário", () => {
    isDemoFebraban = true;
    const onRun = vi.fn();
    setObjectives(doisGrupos());
    render(<ObjectivesStep onRun={onRun} isProcessing={false} />);

    fireEvent.click(screen.getAllByRole("button", { name: /me sugira um objetivo/i })[0]);
    fireEvent.click(screen.getByText(SUGESTAO.title));

    expect(onRun).not.toHaveBeenCalled();
  });
});
