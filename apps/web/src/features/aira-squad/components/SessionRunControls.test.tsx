import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ControleNoEnviar, type SessionRunState } from "./SessionRunControls";

function renderControle(state: SessionRunState, extra: { busy?: boolean; stopping?: boolean } = {}) {
  const onPause = vi.fn();
  const onUnpause = vi.fn();
  const { container } = render(
    <ControleNoEnviar
      state={state}
      busy={extra.busy ?? false}
      stopping={extra.stopping ?? false}
      onPause={onPause}
      onUnpause={onUnpause}
    />,
  );
  return { onPause, onUnpause, container };
}

describe("ControleNoEnviar: um controle só no lugar do enviar (PAU-01/02/10)", () => {
  it("rodando: o Pausar age no clique, sem diálogo", () => {
    const { onPause } = renderControle("running");

    fireEvent.click(screen.getByRole("button", { name: "Pausar o squad" }));

    expect(onPause).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("pausando: o mesmo lugar diz Pausando… e fica desabilitado", () => {
    renderControle("pausing");
    expect(screen.getByRole("button", { name: "Pausando…" })).toBeDisabled();
  });

  it("pausada: a seta do enviar, ativa com o campo vazio, retoma; sem ▶ nem botão de texto", () => {
    const { onUnpause, container } = renderControle("paused");

    const seta = screen.getByRole("button", { name: "Retomar o squad" });
    expect(seta).toBeEnabled();
    expect(container.querySelector(".lucide-arrow-up")).toBeInTheDocument();
    expect(container.querySelector(".lucide-play")).not.toBeInTheDocument();
    fireEvent.click(seta);

    expect(onUnpause).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Pausar o squad" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("retomando: Retomando… desabilitado", () => {
    renderControle("paused", { busy: true });
    expect(screen.getByRole("button", { name: "Retomando…" })).toBeDisabled();
  });

  it("na fila e no gate não há controle: o lugar é o enviar", () => {
    expect(renderControle("queued").container).toBeEmptyDOMElement();
    expect(renderControle("gate").container).toBeEmptyDOMElement();
  });

  it("encerrando: o controle trava junto", () => {
    renderControle("paused", { stopping: true });
    expect(screen.getByRole("button", { name: "Retomar o squad" })).toBeDisabled();
  });
});
