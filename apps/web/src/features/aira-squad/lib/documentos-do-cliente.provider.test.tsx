import { useContext, useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { DocumentoDoClienteContext, DocumentosDoClienteProvider } from "./documentos-do-cliente";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "token-de-teste" }) }));

const resposta = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const PASTA = {
  diretrizes: null,
  documentos: [
    { id: "d1", kind: "documento", nome: "Briefing do gerente", descricao: "", corpoMd: "# Briefing", origem: "arquivo", fonte: null, atualizadoEm: "" },
    { id: "d2", kind: "documento", nome: "Glossário", descricao: "", corpoMd: "# Glossário", origem: "texto", fonte: null, atualizadoEm: "" },
  ],
};

function Abre({ arquivo }: { arquivo: string }) {
  const abrir = useContext(DocumentoDoClienteContext);
  const [saida, setSaida] = useState("…");
  useEffect(() => {
    void abrir?.(arquivo).then((doc) => setSaida(doc ? `${doc.titulo}: ${doc.markdown}` : "saiu"));
  }, [abrir, arquivo]);
  return <p>{saida}</p>;
}

afterEach(() => vi.restoreAllMocks());

/* A sala oferece ao chip de fonte a pasta do cliente, lida uma vez pela rota da camada. */
describe("DocumentosDoClienteProvider", () => {
  it("abre o documento pelo nome de arquivo que o agente citou, lendo a pasta uma vez", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(resposta(PASTA));
    render(
      <DocumentosDoClienteProvider tenantId="t-autocompara">
        <Abre arquivo="briefing-do-gerente.md" />
        <Abre arquivo="inexistente.md" />
      </DocumentosDoClienteProvider>,
    );
    await waitFor(() => expect(screen.getByText("Briefing do gerente: # Briefing")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("saiu")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/squad/clients/t-autocompara/layer");
  });
});
