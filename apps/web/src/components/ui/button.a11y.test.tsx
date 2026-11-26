/**
 * button.a11y.test.tsx — invariantes de acessibilidade do padrão
 * "botão inativo com tooltip explicando o motivo".
 *
 * Contexto: o padrão antigo era
 *   <TooltipTrigger asChild><span tabIndex={0}><Button disabled/></span></TooltipTrigger>
 * O <span tabIndex={0}> existia porque `<button disabled>` nativo não recebe
 * foco nem pointer-events — sem ele, quem navega por teclado nunca alcançaria
 * o tooltip que explica POR QUE o botão está inativo.
 *
 * O padrão novo é `aria-disabled` no próprio Button (sem wrapper). Estes
 * testes fixam o que NÃO pode regredir nessa troca:
 *   1. o botão inativo continua alcançável por Tab;
 *   2. o motivo continua sendo anunciado (aria-describedby no foco);
 *   3. o onClick não dispara — nem no clique, nem no Enter, nem no Espaço;
 *   4. o botão habilitado continua disparando normalmente.
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";

import { Button } from "@aira/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";

const REASON = "Personas está desativada para este cliente";

function InactiveWithTooltip({ onClick }: { onClick: () => void }) {
  return (
    <>
      <button type="button">antes</button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button aria-disabled onClick={onClick}>
            Criar novo
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{REASON}</TooltipContent>
      </Tooltip>
    </>
  );
}

describe("Button aria-disabled (padrão de tooltip em botão inativo)", () => {
  it("continua alcançável por Tab (o que o <span tabIndex={0}> garantia)", async () => {
    const user = userEvent.setup();
    render(<InactiveWithTooltip onClick={vi.fn()} />);

    const antes = screen.getByRole("button", { name: "antes" });
    antes.focus();

    await user.tab();

    expect(screen.getByRole("button", { name: "Criar novo" })).toHaveFocus();
  });

  it("anuncia o motivo no foco (aria-describedby apontando pro tooltip)", async () => {
    const user = userEvent.setup();
    render(<InactiveWithTooltip onClick={vi.fn()} />);

    screen.getByRole("button", { name: "antes" }).focus();
    await user.tab();

    const trigger = screen.getByRole("button", { name: "Criar novo" });
    await waitFor(() => {
      expect(trigger).toHaveAttribute("aria-describedby");
    });

    const describedBy = trigger.getAttribute("aria-describedby") as string;
    const description = document.getElementById(describedBy);
    expect(description).not.toBeNull();
    expect(description).toHaveTextContent(REASON);
  });

  it("não dispara onClick no clique", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<InactiveWithTooltip onClick={onClick} />);

    await user.click(screen.getByRole("button", { name: "Criar novo" }));

    expect(onClick).not.toHaveBeenCalled();
  });

  it("não dispara onClick no Enter", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<InactiveWithTooltip onClick={onClick} />);

    screen.getByRole("button", { name: "Criar novo" }).focus();
    await user.keyboard("{Enter}");

    expect(onClick).not.toHaveBeenCalled();
  });

  it("não dispara onClick no Espaço", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<InactiveWithTooltip onClick={onClick} />);

    screen.getByRole("button", { name: "Criar novo" }).focus();
    await user.keyboard("[Space]");

    expect(onClick).not.toHaveBeenCalled();
  });

  it("mantém hover/foco possíveis: não aplica pointer-events-none no aria-disabled", () => {
    render(<InactiveWithTooltip onClick={vi.fn()} />);

    const className = screen.getByRole("button", { name: "Criar novo" }).className;
    // O ponto do padrão é o elemento continuar hoverável — se esta classe
    // aparecer, o tooltip por hover morre e a regressão é invisível no teste
    // de teclado.
    expect(className).not.toContain("aria-disabled:pointer-events-none");
    // ...e o feedback visual de inativo tem de existir mesmo assim.
    expect(className).toContain("aria-disabled:cursor-not-allowed");
    expect(className).toContain("aria-disabled:text-muted-foreground/50");
  });
});

describe("Button — comportamento existente preservado", () => {
  it("botão habilitado continua disparando onClick (clique, Enter e Espaço)", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Convidar</Button>);

    const button = screen.getByRole("button", { name: "Convidar" });

    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    button.focus();
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(2);

    await user.keyboard("[Space]");
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("disabled real continua bloqueando o clique e saindo da ordem de tabulação", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <>
        <button type="button">antes</button>
        <Button disabled onClick={onClick}>
          Convidar
        </Button>
      </>,
    );

    const button = screen.getByRole("button", { name: "Convidar" });
    expect(button).toBeDisabled();

    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();

    screen.getByRole("button", { name: "antes" }).focus();
    await user.tab();
    expect(button).not.toHaveFocus();
  });

  it("isLoading continua desabilitando de verdade, com aria-busy e spinner", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button isLoading onClick={onClick}>
        Convidar
      </Button>,
    );

    const button = screen.getByRole("button", { name: /Convidar/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("Loading");

    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
