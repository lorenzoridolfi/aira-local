import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CarregarMaisAoRolar } from "./CarregarMaisAoRolar";

/* O stub global (`src/test/setup.ts`) nunca dispara, de propósito. Este guarda os
   observadores vivos e deixa o teste dizer quando a sentinela entra na tela. */
let vivos: { cb: IntersectionObserverCallback; ligado: boolean }[] = [];
let original: typeof IntersectionObserver;

function sentinelaEntraNaTela() {
  for (const o of vivos.filter((v) => v.ligado)) {
    o.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
  }
}

beforeEach(() => {
  vivos = [];
  original = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    private readonly registro: { cb: IntersectionObserverCallback; ligado: boolean };
    constructor(cb: IntersectionObserverCallback) {
      this.registro = { cb, ligado: false };
      vivos.push(this.registro);
    }
    observe() {
      this.registro.ligado = true;
    }
    unobserve() {}
    disconnect() {
      this.registro.ligado = false;
    }
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  globalThis.IntersectionObserver = original;
});

const base = { hasMore: true, loading: false, loadingMore: false, error: null };

describe("CarregarMaisAoRolar", () => {
  it("visível com próxima página: pede mais", () => {
    const onLoadMore = vi.fn();
    render(<CarregarMaisAoRolar {...base} onLoadMore={onLoadMore} />);

    sentinelaEntraNaTela();
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("sem próxima página, não há sentinela", () => {
    const onLoadMore = vi.fn();
    const { container } = render(
      <CarregarMaisAoRolar {...base} hasMore={false} onLoadMore={onLoadMore} />,
    );

    sentinelaEntraNaTela();
    expect(container).toBeEmptyDOMElement();
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it("com a 1ª página ou a seguinte a caminho, não pede", () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(<CarregarMaisAoRolar {...base} loading onLoadMore={onLoadMore} />);
    sentinelaEntraNaTela();

    rerender(<CarregarMaisAoRolar {...base} loadingMore onLoadMore={onLoadMore} />);
    sentinelaEntraNaTela();

    expect(onLoadMore).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando mais…");
  });

  it("volta a observar quando a página chega (e pede de novo se ainda estiver à vista)", () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <CarregarMaisAoRolar {...base} loadingMore onLoadMore={onLoadMore} />,
    );
    rerender(<CarregarMaisAoRolar {...base} onLoadMore={onLoadMore} />);

    sentinelaEntraNaTela();
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("depois de uma falha, não tenta sozinho; o botão tenta", async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn();
    render(<CarregarMaisAoRolar {...base} error="502" onLoadMore={onLoadMore} />);

    sentinelaEntraNaTela();
    expect(onLoadMore).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar mais.");

    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});
