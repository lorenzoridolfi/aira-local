/**
 * Suíte do `rascunho-sujo`: com algum editor sujo, o `beforeunload` pede o diálogo do
 * navegador e a troca de vista pergunta; limpo, desmontado ou sem provider, nada pergunta.
 *
 * ⚠ Monta com `render()` sob `<StrictMode>`, como o vizinho `catalog-library-squads.test`:
 * o efeito que marca e desmarca o editor roda 2x, como no browser.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { StrictMode } from "react";

import {
  AVISO_DE_RASCUNHO,
  RascunhoSujoProvider,
  useAvisaRascunho,
  useConfirmaSairDoRascunho,
} from "./rascunho-sujo";

function Editor({ sujo }: { sujo: boolean }) {
  useAvisaRascunho(sujo);
  return null;
}

let confirmaSair: () => boolean = () => true;
function Sonda() {
  confirmaSair = useConfirmaSairDoRascunho();
  return null;
}

function montar(sujo: boolean, comEditor = true) {
  return render(
    <StrictMode>
      <RascunhoSujoProvider>
        {comEditor ? <Editor sujo={sujo} /> : null}
        <Sonda />
      </RascunhoSujoProvider>
    </StrictMode>,
  );
}

function descarregar(): boolean {
  const evento = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(evento);
  return evento.defaultPrevented;
}

afterEach(() => vi.restoreAllMocks());

describe("rascunho-sujo", () => {
  it("com o editor sujo, o beforeunload pede o diálogo e a troca pergunta", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { unmount } = montar(true);

    expect(descarregar()).toBe(true);
    expect(confirmaSair()).toBe(false);
    expect(confirm).toHaveBeenCalledWith(AVISO_DE_RASCUNHO);
    unmount();
  });

  it("com o editor limpo, nada pergunta", () => {
    const confirm = vi.spyOn(window, "confirm");
    const { unmount } = montar(false);

    expect(descarregar()).toBe(false);
    expect(confirmaSair()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    unmount();
  });

  it("o editor sujo que sai da tela deixa de contar", () => {
    const { rerender, unmount } = montar(true);
    rerender(
      <StrictMode>
        <RascunhoSujoProvider>
          <Sonda />
        </RascunhoSujoProvider>
      </StrictMode>,
    );

    expect(descarregar()).toBe(false);
    unmount();
  });

  it("depois de desmontar o provider, o beforeunload não pergunta mais", () => {
    const { unmount } = montar(true);
    unmount();

    expect(descarregar()).toBe(false);
  });

  it("sem provider, o editor e a troca não fazem nada", () => {
    render(
      <>
        <Editor sujo />
        <Sonda />
      </>,
    );

    expect(confirmaSair()).toBe(true);
    expect(descarregar()).toBe(false);
  });
});
