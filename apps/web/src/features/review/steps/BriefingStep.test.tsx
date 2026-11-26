/**
 * BriefingStep — primeiro passo do wizard de criação de grupo.
 *
 * ⚠️ O passo renderiza o CTA duas vezes (header em md+ e barra flutuante em
 * <md). Sob jsdom os dois existem, então toda consulta ao "Continuar" casa 2×:
 * as asserções usam `getAllByRole` e agem no primeiro (o do header).
 *
 * O componente é controlado: `value`/`onChange` vêm do pai. O harness abaixo
 * mantém o estado num wrapper para que digitar funcione como na tela real.
 */

import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { BriefingStep, type BriefingData } from "./BriefingStep";

const cta = () => screen.getAllByRole("button", { name: /Continuar|Gerando/ })[0];

function Harness({
  initial,
  onContinue = () => {},
  isSubmitting = false,
  onChangeSpy,
}: {
  initial?: Partial<BriefingData>;
  onContinue?: () => void;
  isSubmitting?: boolean;
  onChangeSpy?: (v: BriefingData) => void;
}) {
  const [value, setValue] = useState<BriefingData>({
    name: "",
    descricao: "",
    participantes: 12,
    audience: "b2c",
    ...initial,
  });
  return (
    <BriefingStep
      value={value}
      onChange={(v) => {
        onChangeSpy?.(v);
        setValue(v);
      }}
      onContinue={onContinue}
      isSubmitting={isSubmitting}
    />
  );
}

const renderStep = (props: Parameters<typeof Harness>[0] = {}) => render(<Harness {...props} />);

describe("BriefingStep — validação antes de avançar", () => {
  it("com nome e perfil preenchidos, avança", async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    renderStep({ initial: { name: "Clientes", descricao: "compram no fim de semana" }, onContinue });

    await user.click(cta());

    expect(onContinue).toHaveBeenCalled();
  });

  it("sem nome, o CTA fica desabilitado — não há como avançar", () => {
    const onContinue = vi.fn();
    renderStep({ initial: { descricao: "perfil qualquer" }, onContinue });

    expect(cta()).toBeDisabled();
  });

  it("com nome mas sem perfil, o clique não avança e o erro aparece", async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    renderStep({ initial: { name: "Clientes" }, onContinue });

    await user.click(cta());

    expect(onContinue).not.toHaveBeenCalled();
    expect(screen.getByText("Perfil das personas é obrigatório")).toBeInTheDocument();
    expect(screen.getByLabelText(/Perfil das personas/)).toHaveAttribute("aria-invalid", "true");
  });

  it("o erro some assim que o campo é corrigido", async () => {
    const user = userEvent.setup();
    renderStep({ initial: { name: "Clientes" } });
    await user.click(cta());
    expect(screen.getByText("Perfil das personas é obrigatório")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Perfil das personas/), "x");

    expect(screen.queryByText("Perfil das personas é obrigatório")).not.toBeInTheDocument();
  });

  it("nome só com espaços não habilita o CTA", async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    renderStep({ initial: { name: "  ", descricao: "perfil" }, onContinue });

    expect(cta()).toBeDisabled();
    await user.click(cta());

    expect(onContinue).not.toHaveBeenCalled();
    /* ⚠️ Medido: a mensagem "Nome do grupo é obrigatório" do `validate()` é
       INALCANÇÁVEL pela tela — os dois CTAs já ficam desabilitados quando o nome
       é vazio/em branco, então `handleContinue` nunca roda nesse estado. A
       validação do nome é defesa redundante; a do perfil, não (aquela dispara). */
    expect(screen.queryByText("Nome do grupo é obrigatório")).not.toBeInTheDocument();
  });

  it("enviando: o CTA vira Gerando… e trava", () => {
    renderStep({ initial: { name: "Clientes", descricao: "perfil" }, isSubmitting: true });

    expect(cta()).toBeDisabled();
    expect(screen.getAllByText("Gerando…").length).toBeGreaterThan(0);
  });
});

describe("BriefingStep — campos do briefing", () => {
  it("digitar o nome sobe pelo onChange", async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    renderStep({ onChangeSpy });

    await user.type(screen.getByLabelText("Nome"), "Ab");

    expect(onChangeSpy).toHaveBeenLastCalledWith(expect.objectContaining({ name: "Ab" }));
  });

  it("o rótulo do perfil acompanha o público escolhido", async () => {
    const user = userEvent.setup();
    renderStep();

    expect(screen.getByLabelText("Perfil das personas B2C")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "B2B" }));

    expect(screen.getByLabelText("Perfil das personas B2B")).toBeInTheDocument();
  });

  it("o contexto do produto começa fechado e abre pelo botão", async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    renderStep({ onChangeSpy });

    expect(screen.queryByPlaceholderText(/Descreva o produto/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Contexto do produto/ }));

    await user.type(screen.getByPlaceholderText(/Descreva o produto/), "app");
    expect(onChangeSpy).toHaveBeenLastCalledWith(expect.objectContaining({ contexto: "app" }));
  });

  it("com contexto já preenchido, a seção abre junto com a tela", () => {
    renderStep({ initial: { contexto: "app de fidelidade" } });

    expect(screen.getByPlaceholderText(/Descreva o produto/)).toHaveValue("app de fidelidade");
  });

  it("fechar a seção esconde o campo", async () => {
    const user = userEvent.setup();
    renderStep({ initial: { contexto: "app" } });

    await user.click(screen.getByRole("button", { name: /Contexto do produto/ }));

    expect(screen.queryByPlaceholderText(/Descreva o produto/)).not.toBeInTheDocument();
  });

  it("o slider define a quantidade de participantes", () => {
    const onChangeSpy = vi.fn();
    renderStep({ onChangeSpy });

    expect(screen.getByText("12")).toBeInTheDocument();
    // O `role=slider` do Radix fica no THUMB; o teclado é o caminho acessível.
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });

    expect(onChangeSpy).toHaveBeenLastCalledWith(expect.objectContaining({ participantes: 13 }));
  });
});

describe("BriefingStep — contador do perfil", () => {
  it("fica escondido enquanto o texto é curto", () => {
    renderStep({ initial: { descricao: "curto" } });

    expect(screen.queryByText(/caracteres/)).not.toBeInTheDocument();
  });

  it("aparece a partir da metade do limite", () => {
    renderStep({ initial: { descricao: "x".repeat(10000) } });

    expect(screen.getByText("10.000 / 20.000 caracteres")).toBeInTheDocument();
  });

  it("estourar o limite invalida o campo e trava o CTA", () => {
    renderStep({ initial: { name: "Clientes", descricao: "x".repeat(20001) } });

    expect(screen.getByLabelText(/Perfil das personas/)).toHaveAttribute("aria-invalid", "true");
    expect(cta()).toBeDisabled();
  });
});
