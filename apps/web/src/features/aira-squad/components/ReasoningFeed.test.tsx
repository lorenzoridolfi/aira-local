/**
 * Checklist de fases — UI-01, UI-02, UI-03, UI-04.
 *
 * Substitui o `LivePhaseCard`, que pintava os fragmentos de texto do LLM conforme
 * chegavam. Agora a lista é o roteiro da sessão: cada fase aparece pendente, vira "em
 * andamento" e fecha como concluída — e o texto completo só aparece quando o usuário
 * expande uma fase já concluída.
 */

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ReasoningFeed } from "./ReasoningFeed";
import type { SquadPhase, SquadPlan, SquadProgress } from "../lib/squad-engine";

const PLANO: SquadPlan = {
  session_id: "s1",
  total: 3,
  phases: [
    { phase_id: "1", name: "Enquadramento", index: 1, status: "done" },
    { phase_id: "2", name: "Debate", index: 2, status: "running" },
    { phase_id: "__deliverable__", name: "Entregável", index: 3, status: "pending" },
  ],
};

const EM_ANDAMENTO: SquadProgress = {
  phase_id: "2",
  name: "Debate",
  index: 2,
  total: 3,
  status: "running",
  elapsed_s: 12,
};

const FASE_CONCLUIDA: SquadPhase = {
  phase_id: "1",
  name: "Enquadramento",
  primitive: "frame-challenge",
  text: "## Briefing\n\nO problema real é o desperdício no fim da cadeia.",
  contributors: ["Orquestrador"],
};

/** Abre o painel (ele nasce colapsado) e devolve o conteúdo. */
async function abrir() {
  await userEvent.click(screen.getByRole("button", { expanded: false }));
}

describe("ReasoningFeed — checklist do roteiro", () => {
  it("mostra em que fase está e quantas são", () => {
    render(
      <ReasoningFeed steps={[]} running plan={PLANO} progress={EM_ANDAMENTO} />,
    );
    // Duas ocorrências de propósito: a visível e a do `aria-live` (leitor de tela).
    expect(screen.getAllByText(/2 de 3/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Debate/).length).toBeGreaterThan(0);
  });

  it("renderiza TODAS as fases previstas, inclusive as que ainda não rodaram", async () => {
    render(
      <ReasoningFeed steps={[FASE_CONCLUIDA]} running plan={PLANO} progress={EM_ANDAMENTO} />,
    );
    await abrir();

    for (const nome of ["Enquadramento", "Debate", "Entregável"]) {
      expect(screen.getAllByText(nome).length).toBeGreaterThan(0);
    }
  });

  it("marca concluída, em andamento e pendente conforme o progresso", async () => {
    render(
      <ReasoningFeed steps={[FASE_CONCLUIDA]} running plan={PLANO} progress={EM_ANDAMENTO} />,
    );
    await abrir();

    expect(screen.getByTestId("fase-1")).toHaveAttribute("data-status", "done");
    expect(screen.getByTestId("fase-2")).toHaveAttribute("data-status", "running");
    expect(screen.getByTestId("fase-__deliverable__")).toHaveAttribute(
      "data-status",
      "pending",
    );
  });

  it("o texto completo da fase só aparece quando o usuário expande", async () => {
    render(
      <ReasoningFeed steps={[FASE_CONCLUIDA]} running plan={PLANO} progress={EM_ANDAMENTO} />,
    );
    await abrir();

    expect(screen.queryByText(/desperdício no fim da cadeia/)).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId("fase-1")).getByRole("button"));
    expect(screen.getByText(/desperdício no fim da cadeia/)).toBeInTheDocument();
  });

  it("a fase refeita não repete o documento no chat: diz a versão em Arquivos (VER-07)", async () => {
    render(
      <ReasoningFeed
        steps={[{ ...FASE_CONCLUIDA, version: 2 }]}
        running
        plan={PLANO}
        progress={EM_ANDAMENTO}
      />,
    );
    await abrir();

    const linha = within(screen.getByTestId("fase-1"));
    expect(linha.getByText("Versão 2 em Arquivos")).toBeInTheDocument();
    expect(linha.getByRole("button")).toBeDisabled();
    expect(screen.queryByText(/desperdício no fim da cadeia/)).not.toBeInTheDocument();
  });

  it("mostra o tempo da fase corrente", async () => {
    render(
      <ReasoningFeed
        steps={[]}
        running
        plan={PLANO}
        progress={{ ...EM_ANDAMENTO, elapsed_s: 75 }}
      />,
    );
    await abrir();
    expect(within(screen.getByTestId("fase-2")).getByText("1:15")).toBeInTheDocument();
  });

  it("ao terminar, nenhuma fase fica presa em andamento", async () => {
    render(
      <ReasoningFeed
        steps={[FASE_CONCLUIDA]}
        running={false}
        plan={PLANO}
        progress={{ ...EM_ANDAMENTO, status: "done" }}
      />,
    );
    await abrir();
    for (const id of ["fase-1", "fase-2", "fase-__deliverable__"]) {
      expect(screen.getByTestId(id)).not.toHaveAttribute("data-status", "running");
    }
  });
});

describe("ReasoningFeed — degradação", () => {
  it("sem roteiro (backend antigo), lista as fases que chegaram", async () => {
    render(<ReasoningFeed steps={[FASE_CONCLUIDA]} running />);
    await abrir();

    expect(screen.getAllByText("Enquadramento").length).toBeGreaterThan(0);
    expect(screen.queryByText(/de 3/)).not.toBeInTheDocument();
  });

  it("fase fora do roteiro (receita mudou entre deploys) aparece mesmo assim", async () => {
    const forasteira: SquadPhase = { ...FASE_CONCLUIDA, phase_id: "99", name: "Fase nova" };
    render(
      <ReasoningFeed
        steps={[FASE_CONCLUIDA, forasteira]}
        running
        plan={PLANO}
        progress={EM_ANDAMENTO}
      />,
    );
    await abrir();

    expect(screen.getByTestId("fase-99")).toBeInTheDocument();
    expect(screen.getAllByText(/2 de 3/).length).toBeGreaterThan(0);
  });
});

describe("ReasoningFeed — na fila", () => {
  it("a linha da fase diz a fila, sem cronômetro, e aberta não diz que a sessão está iniciando", async () => {
    render(<ReasoningFeed steps={[]} running momento="na-fila" />);

    expect(screen.getByText("Na fila · aguardando a vez")).toBeInTheDocument();
    expect(screen.queryByText(/\d:\d\d/)).not.toBeInTheDocument();
    await abrir();

    expect(screen.getByText("Começa sozinha quando chegar a vez")).toBeInTheDocument();
    expect(screen.queryByText("Iniciando a sessão…")).not.toBeInTheDocument();
  });

  it("na fila para retomar, a linha da fase é a mesma e o detalhe diz que a sessão continua", async () => {
    render(<ReasoningFeed steps={[]} running momento="na-fila-para-retomar" />);

    expect(screen.getByText("Na fila · aguardando a vez")).toBeInTheDocument();
    expect(screen.queryByText(/\d:\d\d/)).not.toBeInTheDocument();
    await abrir();

    expect(screen.getByText("Continua de onde parou quando chegar a vez")).toBeInTheDocument();
    expect(screen.queryByText("Começa sozinha quando chegar a vez")).not.toBeInTheDocument();
    expect(screen.queryByText("Iniciando a sessão…")).not.toBeInTheDocument();
  });

  it("fora da fila, sem fases ainda, segue dizendo que a sessão está iniciando", async () => {
    render(<ReasoningFeed steps={[]} running />);
    await abrir();

    expect(screen.getByText("Iniciando a sessão…")).toBeInTheDocument();
  });
});
