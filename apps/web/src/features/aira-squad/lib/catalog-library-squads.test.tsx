/**
 * Suíte do `useCatalogLibrarySquads`: a aba Squads busca TODAS as squads de
 * `GET /squad/v1/catalog/squads` ao montar — requisição própria, não o cache do
 * `SquadCatalogProvider` (que busca uma vez por sessão do app).
 *
 * ⚠ Monta com `render()` + componente-sonda sob `<StrictMode>`, NÃO com `renderHook`:
 * é o `render()` que invoca os efeitos 2x como o browser (ver `use-library-profiles.test`).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";

import { apiFetch } from "@/lib/api";

import type { CatalogSquad } from "./squad-catalog";
import {
  CATALOG_SQUADS_PATH,
  toLibrarySquad,
  useCatalogLibrarySquads,
} from "./catalog-library-squads";
import type { LibrarySquads } from "./use-library-squads";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

let token: string | null = "fake-token";
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: token }),
}));

let customerHeaders: Record<string, string> | undefined;
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({ customerHeaders }),
}));

const apiFetchMock = vi.mocked(apiFetch);

function squad(id: string, extra: Partial<CatalogSquad> = {}): CatalogSquad {
  return {
    id,
    name: id,
    mission: "",
    status: "live",
    leadId: "",
    leadTitle: "Facilitador",
    keywords: [],
    members: [{ expertId: "analista", skillIds: ["swot"] }],
    ...extra,
  };
}

const SQUADS = [squad("sprint", { engineSlug: "sprint" }), squad("comite"), squad("painel")];

let latest: LibrarySquads;

function Probe() {
  latest = useCatalogLibrarySquads();
  return null;
}

const tree = (
  <StrictMode>
    <Probe />
  </StrictMode>
);

beforeEach(() => {
  token = "fake-token";
  customerHeaders = undefined;
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation(async () => SQUADS);
});

describe("useCatalogLibrarySquads", () => {
  it("dispara a requisição ao montar e devolve TODAS as squads, na ordem da API", async () => {
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));

    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    expect(apiFetchMock.mock.calls[0][0]).toBe(CATALOG_SQUADS_PATH);
    expect(latest.squads.map((s) => s.id)).toEqual(["sprint", "comite", "painel"]);
    expect(latest.orchestrators).toEqual([]);
    expect(latest.error).toBeNull();
  });

  it("nasce carregando — o seed único da tela não congela uma lista vazia", () => {
    apiFetchMock.mockImplementation(() => new Promise(() => {}));
    render(tree);
    expect(latest.loading).toBe(true);
    expect(latest.squads).toEqual([]);
  });

  it("manda o x-customer-id do cliente escolhido", async () => {
    customerHeaders = { "x-customer-id": "t-itau" };
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));
    expect(apiFetchMock.mock.calls[0][1]).toMatchObject({
      headers: { "x-customer-id": "t-itau" },
    });
  });

  it("erro da requisição vira Error e lista vazia", async () => {
    apiFetchMock.mockImplementation(async () => {
      throw new Error("falhou");
    });
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));
    expect(latest.error?.message).toBe("falhou");
    expect(latest.squads).toEqual([]);
  });
});

describe("toLibrarySquad", () => {
  it("usa o engineSlug da API e cai no id quando ele falta", () => {
    expect(toLibrarySquad(squad("a", { engineSlug: "motor-a" })).engineSlug).toBe("motor-a");
    expect(toLibrarySquad(squad("b")).engineSlug).toBe("b");
    expect(toLibrarySquad(squad("b")).recipe).toBe("");
  });
});
