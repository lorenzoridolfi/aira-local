/**
 * O cliente do seletor do header do Squad Studio sobrevive à troca de squad. O `ComposeView`
 * desmonta enquanto o squad novo carrega; com a escolha no estado dele, abrir a ficha de um
 * squad na aba Cliente voltava ao cliente da plataforma e a aba ia para o Workflows (01/11).
 */

import { useState } from "react";
import { describe, expect, it } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import { ClienteDoStudioProvider, useClienteDoStudio } from "./cliente-do-studio";

let escolher: (cliente: string | null) => void = () => {};
let remontar: () => void = () => {};

function Seletor({ plataforma }: { plataforma: string | null }) {
  const [cliente, setCliente] = useClienteDoStudio(plataforma);
  escolher = setCliente;
  return <span data-testid="cliente">{cliente ?? "Visão geral"}</span>;
}

/** O consumidor desmonta e volta (o "Carregando squad…"), com o provider de pé. */
function Estudio({ plataforma }: { plataforma: string | null }) {
  const [vez, setVez] = useState(0);
  remontar = () => setVez((v) => v + 1);
  return <Seletor key={vez} plataforma={plataforma} />;
}

const montar = (plataforma: string | null) =>
  render(
    <ClienteDoStudioProvider>
      <Estudio plataforma={plataforma} />
    </ClienteDoStudioProvider>,
  );
const cliente = () => screen.getByTestId("cliente").textContent;

describe("useClienteDoStudio", () => {
  it("começa no cliente em que a MJV já está atuando", () => {
    montar("t-plataforma");
    expect(cliente()).toBe("t-plataforma");
  });

  it("a escolha sobrevive ao consumidor desmontar e montar de novo, como na troca de squad", () => {
    montar(null);
    act(() => escolher("t-auto"));
    act(() => remontar());
    expect(cliente()).toBe("t-auto");
  });

  it("escolher Visão geral também fica", () => {
    montar("t-plataforma");
    act(() => escolher(null));
    act(() => remontar());
    expect(cliente()).toBe("Visão geral");
  });

  it("trocar o cliente da plataforma (a combo da sidebar) recomeça dele", () => {
    const { rerender } = montar("t-a");
    act(() => escolher("t-auto"));
    rerender(
      <ClienteDoStudioProvider>
        <Estudio plataforma="t-b" />
      </ClienteDoStudioProvider>,
    );
    expect(cliente()).toBe("t-b");
  });

  it("cada provider começa do zero: dois estúdios não dividem a escolha", () => {
    montar(null);
    act(() => escolher("t-auto"));
    const outro = renderHook(() => useClienteDoStudio(null), { wrapper: ClienteDoStudioProvider });
    expect(outro.result.current[0]).toBeNull();
  });
});
