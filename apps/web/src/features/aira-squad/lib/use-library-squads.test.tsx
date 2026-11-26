/**
 * Suíte do `useLibrarySquads` (spec `library-squads-do-corpus`, T7).
 *
 * ⚠ Monta com `render()` + componente-sonda, NÃO com `renderHook`. Medido na suíte
 * irmã (`use-squad-catalog.test.tsx`): sob `<StrictMode>`, `render()` invoca os
 * efeitos 2x (como o browser) e `renderHook` com wrapper invoca **1x** — o caso de
 * requisição duplicada passaria contra código bugado. Não trocar de helper.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";

import { apiFetch } from "@/lib/api";

import { useLibrarySquads, type LibrarySquads } from "./use-library-squads";
import type { LibrarySquadsResponse } from "./squad-catalog";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

let token: string | null = "fake-token";
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: token }),
}));

const apiFetchMock = vi.mocked(apiFetch);

const LIBRARY_SQUADS_PATH = "/squad/catalog/library-squads";

const RESPOSTA = {
  squads: [
    { id: "innovation-crew-v3", name: "Inovação v3", recipe: "ideation-workshop-v3" },
    { id: "comite-de-crise-risco", name: "Comitê de Crise: Risco", recipe: "crisis-committee" },
  ],
  orchestrators: [
    { id: "orch:innovation-crew-v3", name: "Orquestrador" },
    { id: "orch:comite-de-crise-risco", name: "Coordenador do Comitê" },
  ],
} as unknown as LibrarySquadsResponse;

let latest: LibrarySquads;

function Probe() {
  latest = useLibrarySquads();
  return null;
}

const tree = (
  <StrictMode>
    <Probe />
  </StrictMode>
);

beforeEach(() => {
  token = "fake-token";
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation(async () => RESPOSTA);
});

describe("useLibrarySquads", () => {
  it("carrega os squads do corpus e os orquestradores no shape do contrato", async () => {
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));

    expect(latest.squads.map((s) => s.id)).toEqual([
      "innovation-crew-v3",
      "comite-de-crise-risco",
    ]);
    expect(latest.orchestrators.map((o) => o.id)).toEqual([
      "orch:innovation-crew-v3",
      "orch:comite-de-crise-risco",
    ]);
    expect(latest.error).toBeNull();
    expect(apiFetchMock.mock.calls[0][0]).toBe(LIBRARY_SQUADS_PATH);
  });

  it("dispara UMA requisição sob StrictMode (o double-invoke não duplica o pedido)", async () => {
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));

    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });

  it("sem sessão ainda, nenhuma leitura sai", () => {
    token = null;
    render(tree);

    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(latest.squads).toEqual([]);
    expect(latest.orchestrators).toEqual([]);
  });

  it("as duas listas vazias têm identidade estável entre renders", async () => {
    apiFetchMock.mockImplementation(async () => {
      throw new Error("500");
    });
    render(tree);
    await waitFor(() => expect(latest.error).not.toBeNull());

    const squads = latest.squads;
    const orquestradores = latest.orchestrators;
    render(tree);
    await waitFor(() => expect(latest.error).not.toBeNull());

    expect(latest.squads).toBe(squads);
    expect(latest.orchestrators).toBe(orquestradores);
  });

  it("falha vira Error, não string", async () => {
    apiFetchMock.mockImplementation(async () => {
      throw new Error("catálogo indisponível");
    });
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));

    expect(latest.error).toBeInstanceOf(Error);
    expect(latest.error?.message).toContain("catálogo indisponível");
    expect(latest.squads).toEqual([]);
  });
});
