import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ProposalChatCard, oQueFica, tituloDaProposta } from "./ProposalChatCard";
import type { SquadChatProposta } from "../lib/squad-engine";

const sintese: SquadChatProposta = {
  id: "prop-1",
  tipo: "sintese",
  desde_fase: 5,
  instrucao: "Deixe o entregável mais curto.",
  resumo: "Pediu o entregável mais curto.",
};
const daFase3: SquadChatProposta = { ...sintese, id: "prop-2", tipo: "fase", desde_fase: 3, resumo: "" };

describe("ProposalChatCard", () => {
  it("pendente: diz o que refaz, o que fica, e o botão confirma", () => {
    const onConfirm = vi.fn();
    render(<ProposalChatCard proposta={sintese} status="pending" pending={false} onConfirm={onConfirm} />);

    expect(screen.getByText("Refazer só a síntese do entregável")).toBeInTheDocument();
    expect(screen.getByText("“Pediu o entregável mais curto.”")).toBeInTheDocument();
    expect(screen.getByText(/As fases ficam como estão; só o entregável muda\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e começar a versão nova" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("da fase 3: cita a instrução quando não há resumo, e o que fica", () => {
    render(<ProposalChatCard proposta={daFase3} status="pending" pending onConfirm={() => {}} />);

    expect(screen.getByText("Refazer a partir da fase 3")).toBeInTheDocument();
    expect(screen.getByText("“Deixe o entregável mais curto.”")).toBeInTheDocument();
    expect(screen.getByText(/As fases 1 a 2 ficam como estão\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Começando…" })).toBeDisabled();
  });

  it("confirmada: vira registro com a versão", () => {
    render(<ProposalChatCard proposta={sintese} status="confirmed" versao={2} pending={false} onConfirm={() => {}} />);

    expect(screen.getByText("Versão 2 começou · “Pediu o entregável mais curto.”")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("os textos cobrem as três formas de refazer", () => {
    expect(tituloDaProposta({ ...daFase3, desde_fase: 1 })).toBe("Refazer desde a fase 1");
    expect(oQueFica({ ...daFase3, desde_fase: 1 })).toMatch(/Nada do que foi feito fica/);
    expect(oQueFica({ ...daFase3, desde_fase: 2 })).toBe("A fase 1 fica como está.");
  });
});
