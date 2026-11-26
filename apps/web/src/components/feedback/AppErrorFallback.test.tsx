import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ErrorBoundary } from "@aira/ui/components/error-boundary";
import { reiniciarEstadoDoChunk, tratarFalhaDeChunk } from "@/lib/chunk-reload";
import { AppErrorFallback } from "./AppErrorFallback";

function Boom(): never {
  throw new Error("boom");
}

function renderComErro() {
  render(
    <ErrorBoundary fallback={<AppErrorFallback />}>
      <Boom />
    </ErrorBoundary>,
  );
}

describe("AppErrorFallback", () => {
  beforeEach(() => {
    reiniciarEstadoDoChunk();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("erro comum mostra a mensagem genérica com Recarregar", () => {
    renderComErro();

    expect(screen.getByRole("alert")).toHaveTextContent("Algo deu errado");
    expect(screen.getByRole("button", { name: "Recarregar" })).toBeInTheDocument();
  });

  it("depois de um chunk que falhou, diz que saiu uma versão nova", () => {
    const storage = { getItem: () => String(Date.now()), setItem: () => {} };
    tratarFalhaDeChunk({ preventDefault: () => {} }, { storage, reload: () => {} });
    renderComErro();

    expect(screen.getByRole("alert")).toHaveTextContent("Saiu uma versão nova da plataforma");
    expect(screen.queryByText("Algo deu errado")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recarregar" })).toBeInTheDocument();
  });
});
