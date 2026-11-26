import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GateChatCard } from "./GateChatCard";
import type { GateQuestion, SquadGate } from "../lib/squad-engine";

const framing: SquadGate = { kind: "framing", phase_id: "p2" };
const winner: SquadGate = { kind: "winner", phase_id: "p5" };
const question = (multi: boolean): GateQuestion => ({
  prompt: "Qual recorte seguimos?",
  multi,
  options: [
    { id: "a", label: "Foco em PJ", description: "O painel lê só PJ." },
    { id: "b", label: "Foco em PF", description: "O painel lê só PF." },
  ],
});

describe("GateChatCard", () => {
  it("pendente (framing): título, hint e botão que aprova sem escolha", () => {
    const onAnswer = vi.fn();
    render(<GateChatCard gate={framing} status="pending" pending={false} onAnswer={onAnswer} />);
    expect(screen.getByText("Valide o problema e os critérios")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Aprovar e continuar/ }));
    expect(onAnswer).toHaveBeenCalledWith([]);
  });

  it("pendente (winner) com aprovação em voo: botão desabilitado em Retomando…", () => {
    render(<GateChatCard gate={winner} status="pending" pending onAnswer={() => {}} />);
    expect(screen.getByText("Confirme a ideia vencedora")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retomando…/ })).toBeDisabled();
  });

  it("com pergunta de escolha única: a pergunta é o título e o clique na opção já responde", () => {
    const onAnswer = vi.fn();
    render(
      <GateChatCard
        gate={{ ...framing, question: question(false) }}
        status="pending"
        pending={false}
        onAnswer={onAnswer}
      />,
    );
    expect(screen.getByText("Qual recorte seguimos?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Aprovar e continuar/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Foco em PF/ }));
    expect(onAnswer).toHaveBeenCalledWith(["b"]);
  });

  it("com pergunta de escolha múltipla: as opções acumulam e Continuar envia", () => {
    const onAnswer = vi.fn();
    render(
      <GateChatCard
        gate={{ ...framing, question: question(true) }}
        status="pending"
        pending={false}
        onAnswer={onAnswer}
      />,
    );
    const continuar = screen.getByRole("button", { name: /Continuar/ });
    expect(continuar).toBeDisabled();
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(continuar);
    expect(onAnswer).toHaveBeenCalledWith(["a", "b"]);
  });

  it("aprovado: registro compacto com a nota do ajuste", () => {
    render(
      <GateChatCard
        gate={framing}
        status="approved"
        note="peso 5 no critério 2"
        pending={false}
        onAnswer={() => {}}
      />,
    );
    expect(screen.getByText(/Aprovado/)).toBeInTheDocument();
    expect(screen.getByText(/peso 5 no critério 2/)).toBeInTheDocument();
  });

  it("respondido com pergunta: o registro diz Respondido e cita a escolha", () => {
    render(
      <GateChatCard
        gate={{ ...framing, question: question(false) }}
        status="approved"
        note="Foco em PF"
        pending={false}
        onAnswer={() => {}}
      />,
    );
    expect(screen.getByText(/Respondido · “Foco em PF”/)).toBeInTheDocument();
  });

  it("aprovado sem nota: só o registro", () => {
    render(<GateChatCard gate={framing} status="approved" pending={false} onAnswer={() => {}} />);
    expect(screen.getByText("Aprovado")).toBeInTheDocument();
  });
});
