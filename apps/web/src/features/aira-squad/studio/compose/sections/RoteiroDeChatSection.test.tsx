/**
 * O cartão Roteiro de chat do bloco 5 (29/10): a Flint propõe ao entrar, o autor valida,
 * tira ou escreve a sua. Sobre a fixture real (o comitê de crise), com a Flint dublada.
 */

import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import { loadStudioCorpus } from "../../lib/studio-fixture";
import type { LinhaProposta } from "../../lib/roteiro-de-chat";
import type { StudioSquad } from "../../lib/studio-types";
import { RoteiroDeChatSection } from "./RoteiroDeChatSection";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const corpus = loadStudioCorpus();
const crise = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
const squadDaCrise = corpus.squads.find((s) => s.recipeSlug === crise.slug)!;

const PROPOSTA: LinhaProposta[] = [
  { momento: "gate", fase: crise.phases[0].phaseId, mensagem: "Por que descartaram o canal?", esperado: "Cita a fase." },
  { momento: "entrega", mensagem: "De onde veio o 18%?", esperado: "Aponta a fonte." },
];

function Cartao({
  propor,
  inicial = squadDaCrise,
  recipe = crise,
}: {
  propor: ((pedido: unknown) => Promise<LinhaProposta[]>) | null;
  inicial?: StudioSquad;
  recipe?: typeof crise;
}) {
  const [squad, setSquad] = useState<StudioSquad>(inicial);
  return (
    <RoteiroDeChatSection
      squad={squad}
      recipe={recipe}
      onChange={(fn) => setSquad((s) => fn(s))}
      propor={propor}
    />
  );
}

describe("RoteiroDeChatSection", () => {
  it("com fases e sem roteiro, a Flint propõe ao entrar, e as linhas chegam à espera", async () => {
    const propor = vi.fn().mockResolvedValue(PROPOSTA);
    render(<Cartao propor={propor} />);

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2));
    expect(propor).toHaveBeenCalledTimes(1);
    expect(propor.mock.calls[0][0]).toMatchObject({ nome: squadDaCrise.name });
    expect(screen.getByTestId("roteiro-a-validar")).toHaveTextContent("2 mensagens a validar");
    expect(screen.getAllByText("Proposta")).toHaveLength(2);
    expect(screen.getByDisplayValue("Por que descartaram o canal?")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Roteiro proposto", expect.anything());
    // Com linhas, o botão passa a dizer Gerar de novo.
    expect(screen.getByRole("button", { name: /Gerar de novo/ })).toBeInTheDocument();
  });

  it("validar troca Proposta por Validada e zera a contagem; tirar remove a linha", async () => {
    render(<Cartao propor={vi.fn().mockResolvedValue(PROPOSTA)} />);
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2));

    fireEvent.click(screen.getByRole("button", { name: "Validar a mensagem 1" }));
    const primeira = screen.getByRole("listitem", { name: "Mensagem 1" });
    expect(within(primeira).getByText("Validada")).toBeInTheDocument();
    expect(screen.getByTestId("roteiro-a-validar")).toHaveTextContent("1 mensagem a validar");

    fireEvent.click(screen.getByRole("button", { name: "Tirar a mensagem 2" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByTestId("roteiro-a-validar")).toBeNull();
  });

  it("a linha do autor nasce validada", async () => {
    render(<Cartao propor={null} inicial={{ ...squadDaCrise, chatScript: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar mensagem" }));
    const linha = screen.getByRole("listitem", { name: "Mensagem 1" });
    expect(within(linha).getByText("Validada")).toBeInTheDocument();
    fireEvent.change(within(linha).getByLabelText("Mensagem"), { target: { value: "Faz o plano de mídia." } });
    expect(screen.getByDisplayValue("Faz o plano de mídia.")).toBeInTheDocument();
  });

  it("sem a Flint (sem token) não propõe sozinho nem mostra o botão", () => {
    render(<Cartao propor={null} />);
    expect(screen.queryByRole("button", { name: /Gerar/ })).toBeNull();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("sem fases, diz para definir o processo e não propõe", () => {
    const propor = vi.fn().mockResolvedValue(PROPOSTA);
    render(<Cartao propor={propor} recipe={{ ...crise, phases: [] }} />);
    expect(screen.getByText(/Defina as fases no bloco 3/)).toBeInTheDocument();
    expect(propor).not.toHaveBeenCalled();
  });

  it("a Flint fora avisa e deixa o cartão para o autor escrever", async () => {
    render(<Cartao propor={vi.fn().mockRejectedValue(new Error("502"))} />);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Não foi possível propor o roteiro. Tente de novo."),
    );
    expect(screen.getByRole("button", { name: "Adicionar mensagem" })).toBeInTheDocument();
  });

  /* O ensaio (29/10): as linhas validadas vão a uma sessão concluída, e o resultado
     diz o placar e, por linha, Atende ou Não atende com o motivo. */
  it("o ensaio roda as validadas na sessão escolhida e mostra o placar", async () => {
    const validadas = {
      ...squadDaCrise,
      chatScript: [
        { id: "a", momento: "entrega" as const, fase: null, mensagem: "De onde veio o 18%?", esperado: "Aponta a fonte.", validada: true },
        { id: "b", momento: "entrega" as const, fase: null, mensagem: "Proposta", esperado: "à espera", validada: false },
      ],
    };
    const ensaiar = vi.fn().mockResolvedValue([
      { momento: "entrega", fase: null, mensagem: "De onde veio o 18%?", resposta: "Da aba Proposta.", atende: false, motivo: "Não apontou a fonte." },
    ]);
    const ensaio = {
      listarSessoes: vi.fn().mockResolvedValue([{ id: "sid-1", desafio: "Preço para PJ", criada: "2026-10-28" }]),
      ensaiar,
    };
    function ComEnsaio() {
      const [squad, setSquad] = useState<StudioSquad>(validadas);
      return (
        <RoteiroDeChatSection squad={squad} recipe={crise} onChange={(fn) => setSquad((s) => fn(s))} propor={null} ensaio={ensaio} />
      );
    }
    render(<ComEnsaio />);

    const ensaiarBtn = await screen.findByRole("button", { name: "Ensaiar" });
    await waitFor(() => expect(ensaiarBtn).toBeEnabled());
    fireEvent.click(ensaiarBtn);

    await waitFor(() => expect(screen.getByTestId("placar-do-ensaio")).toHaveTextContent("0 de 1 mensagem atende"));
    expect(ensaiar).toHaveBeenCalledWith("sid-1", [
      { momento: "entrega", mensagem: "De onde veio o 18%?", esperado: "Aponta a fonte." },
    ]);
    const resultado = screen.getByRole("listitem", { name: "Resultado 1" });
    expect(within(resultado).getByText("Não atende")).toBeInTheDocument();
    expect(within(resultado).getByText("Não apontou a fonte.")).toBeInTheDocument();
  });

  it("sem sessão concluída, o ensaio diz como conseguir uma", async () => {
    const ensaio = { listarSessoes: vi.fn().mockResolvedValue([]), ensaiar: vi.fn() };
    render(
      <RoteiroDeChatSection
        squad={{ ...squadDaCrise, chatScript: [{ id: "a", momento: "entrega", fase: null, mensagem: "m", esperado: "e", validada: true }] }}
        recipe={crise}
        onChange={() => {}}
        propor={null}
        ensaio={ensaio}
      />,
    );
    expect(await screen.findByText(/Nenhuma sessão concluída deste squad/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ensaiar" })).toBeNull();
  });

  it("Gerar de novo troca a proposta pendente e guarda o que o autor validou", async () => {
    const propor = vi
      .fn()
      .mockResolvedValueOnce(PROPOSTA)
      .mockResolvedValueOnce([{ momento: "entrega", mensagem: "Nova proposta", esperado: "e" }]);
    render(<Cartao propor={propor} />);
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Validar a mensagem 1" }));

    fireEvent.click(screen.getByRole("button", { name: /Gerar de novo/ }));
    await waitFor(() => expect(screen.getByDisplayValue("Nova proposta")).toBeInTheDocument());

    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByDisplayValue("Por que descartaram o canal?")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("De onde veio o 18%?")).toBeNull();
  });
});
