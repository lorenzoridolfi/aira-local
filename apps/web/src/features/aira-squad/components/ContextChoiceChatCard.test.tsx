import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  AVISO_FORA_DE_CURSO,
  AVISO_MOMENTO_MUDOU,
  AVISO_VERSAO_NOVA,
  ContextChoiceChatCard,
  contextoNaFaseCorrente,
  textoAdiante,
  textoDaEscolha,
} from "./ContextChoiceChatCard";
import type { SquadChatEscolhaContexto } from "../lib/squad-engine";

const card: SquadChatEscolhaContexto = {
  id: "ctx-1",
  resumo: "O público mudou para PMEs.",
  fase_atual: { n: 3, chave: "f3", nome: "Priorização" },
  sugerida: { n: 2, chave: "f2", nome: "análise de concorrentes", motivo: "olha o público antigo" },
  fases_anteriores: [
    { n: 1, chave: "f1", nome: "Enquadramento" },
    { n: 2, chave: "f2", nome: "análise de concorrentes" },
  ],
  total_fases: 5,
  estado: "pendente",
  escolha: null,
};
const semSugestao = { ...card, sugerida: null };

const nomes: Record<number, string> = { 4: "Roadmap" };

describe("ContextChoiceChatCard", () => {
  it("pendente: resumo, 'Só dali em diante' marcada por padrão, aviso da versão nova escondido", () => {
    const onApply = vi.fn();
    render(<ContextChoiceChatCard contexto={card} aplicando={false} nomeDaFase={(n) => nomes[n]} onApply={onApply} />);

    expect(screen.getByText("“O público mudou para PMEs.”")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Só dali em diante" })).toBeChecked();
    expect(
      screen.getByText("Entra a partir da fase 4 (Roadmap); as fases 1 a 3 ficam como estão."),
    ).toBeInTheDocument();
    // O aviso tem o lugar reservado (o Aplicar não se move no clique), mas fica escondido.
    expect(screen.getByText(AVISO_VERSAO_NOVA)).toHaveAttribute("aria-hidden", "true");

    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onApply).toHaveBeenCalledWith({ opcao: "adiante" });
  });

  it("refazer a fase atual: avisa a versão nova e manda desde_fase = N", () => {
    const onApply = vi.fn();
    render(<ContextChoiceChatCard contexto={card} aplicando={false} onApply={onApply} />);

    expect(
      screen.getByText("Refaz a fase 3 (Priorização) com o contexto novo; o documento dela ganha uma versão nova."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Refazer a fase atual" }));
    expect(screen.getByText(AVISO_VERSAO_NOVA)).toHaveAttribute("aria-hidden", "false");

    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onApply).toHaveBeenCalledWith({ opcao: "refazer", desde_fase: 3 });
  });

  it("fase anterior: a sugerida vem pré-selecionada com o motivo; trocar no select manda a fase escolhida", () => {
    const onApply = vi.fn();
    render(<ContextChoiceChatCard contexto={card} aplicando={false} onApply={onApply} />);

    expect(screen.getByText("A análise de concorrentes (fase 2) parece afetada: olha o público antigo")).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: "Fase de onde refazer" });
    expect(select).toHaveValue("2");

    fireEvent.click(screen.getByRole("radio", { name: "Refazer de uma fase anterior" }));
    expect(screen.getByText(AVISO_VERSAO_NOVA)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onApply).toHaveBeenLastCalledWith({ opcao: "refazer", desde_fase: 2 });

    fireEvent.change(select, { target: { value: "1" } });
    expect(screen.getByRole("radio", { name: "Refazer de uma fase anterior" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onApply).toHaveBeenLastCalledWith({ opcao: "refazer", desde_fase: 1 });
  });

  it("sem sugestão, a opção 3 só aplica depois de escolher a fase", () => {
    render(<ContextChoiceChatCard contexto={semSugestao} aplicando={false} onApply={() => {}} />);

    expect(screen.queryByText(/parece afetada/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Refazer de uma fase anterior" }));
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeDisabled();
  });

  it("na fase 1 não há a opção 3", () => {
    render(
      <ContextChoiceChatCard
        contexto={{ ...semSugestao, fase_atual: { n: 1, chave: "f1", nome: "Enquadramento" }, fases_anteriores: [] }}
        aplicando={false}
        onApply={() => {}}
      />,
    );

    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("aplicando: botão 'Aplicando…' desabilitado", () => {
    render(<ContextChoiceChatCard contexto={card} aplicando onApply={() => {}} />);

    expect(screen.getByRole("button", { name: "Aplicando…" })).toBeDisabled();
  });

  it("escolhido: vira registro compacto da opção", () => {
    render(
      <ContextChoiceChatCard
        contexto={{ ...card, estado: "escolhido", escolha: { opcao: "refazer", desde_fase: 2 } }}
        aplicando={false}
        onApply={() => {}}
      />,
    );

    expect(
      screen.getByText("Contexto novo · Refez desde a fase 2 (análise de concorrentes) · “O público mudou para PMEs.”"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("expirado: fecha com o aviso do 409", () => {
    render(
      <ContextChoiceChatCard
        contexto={{ ...card, estado: "expirado" }}
        aviso={AVISO_MOMENTO_MUDOU}
        aplicando={false}
        onApply={() => {}}
      />,
    );

    expect(screen.getByText(new RegExp(AVISO_MOMENTO_MUDOU))).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("acompanha a fase: com a sessão na fase 4, a atual é a 4 e é ela que o Aplicar refaz", () => {
    const onApply = vi.fn();
    render(
      <ContextChoiceChatCard
        contexto={card}
        aplicando={false}
        nomeDaFase={(n) => nomes[n]}
        faseCorrente={{ n: 4, chave: "f4", nome: "Roadmap" }}
        onApply={onApply}
      />,
    );

    expect(
      screen.getByText("Refaz a fase 4 (Roadmap) com o contexto novo; o documento dela ganha uma versão nova."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Refazer a fase atual" }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onApply).toHaveBeenCalledWith({ opcao: "refazer", desde_fase: 4 });
  });

  it("a fase que a sessão passou desde que o card abriu vira fase anterior", () => {
    const naFase4 = contextoNaFaseCorrente(card, { n: 4, chave: "f4", nome: "Roadmap" });
    expect(naFase4.fase_atual.n).toBe(4);
    expect(naFase4.fases_anteriores.map((f) => f.n)).toEqual([1, 2, 3]);
    // Nunca volta para trás da fase do card.
    expect(contextoNaFaseCorrente(card, { n: 2, chave: "f2", nome: "x" })).toBe(card);
  });

  it("na última fase, só dali em diante entra no entregável", () => {
    render(
      <ContextChoiceChatCard
        contexto={card}
        aplicando={false}
        faseCorrente={{ n: 5, chave: "f5", nome: "Síntese" }}
        onApply={() => {}}
      />,
    );
    expect(screen.getByText("Entra no entregável; as fases ficam como estão.")).toBeInTheDocument();
  });

  it("fora de curso: o card fecha com o aviso, sem opções nem Aplicar", () => {
    render(<ContextChoiceChatCard contexto={card} aplicando={false} emCurso={false} onApply={() => {}} />);

    expect(screen.getByText(new RegExp(AVISO_FORA_DE_CURSO))).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplicar" })).not.toBeInTheDocument();
  });

  it("textos: última fase entra no entregável; registro das três escolhas", () => {
    expect(textoAdiante({ ...card, fase_atual: { n: 5, chave: "f5", nome: "Síntese" } })).toBe(
      "Entra no entregável; as fases ficam como estão.",
    );
    expect(textoAdiante({ ...card, fase_atual: { n: 2, chave: "f2", nome: "x" } })).toBe(
      "Entra a partir da fase 3; as fases 1 e 2 ficam como estão.",
    );
    expect(textoDaEscolha({ ...card, escolha: { opcao: "adiante", desde_fase: 4 } })).toBe("Só dali em diante");
    expect(textoDaEscolha({ ...card, escolha: { opcao: "refazer", desde_fase: 3 } })).toBe(
      "Refez a fase atual (fase 3)",
    );
  });
});
