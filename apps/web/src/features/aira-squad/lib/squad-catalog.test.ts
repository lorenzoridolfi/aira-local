import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getSquad,
  getSquadEditCapability,
  listExperts,
  listLibrarySquads,
  listProfiles,
  listSquads,
} from "./squad-catalog";

afterEach(() => {
  vi.unstubAllGlobals();
});

// As leituras passam pela apiFetch (lib/api.ts), que lê `res.ok`, `res.status`,
// `res.headers` e `res.text()`/`res.json()` — então o stub devolve um Response
// real (o mock mínimo {ok, json} não tem headers/text e quebra a apiFetch).
// `init` entra na assinatura (opcional) para os casos que afirmam sobre os HEADERS que
// a apiFetch montou — sem ele, `mock.calls[0][1]` não existe no tipo da tupla.
function stubFetch(impl: (url: string) => { status?: number; ok?: boolean; json?: () => Promise<unknown> }) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    const r = impl(url);
    const status = r.status ?? 200;
    if (r.ok === false || status >= 400 || status === 204) {
      return new Response(null, { status });
    }
    const data = r.json ? await r.json() : {};
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("listExperts", () => {
  it("busca o catálogo de experts e devolve o array", async () => {
    const fetchMock = stubFetch(() => ({ json: async () => [{ id: "e1" }, { id: "e2" }] }));
    const experts = await listExperts();
    expect(experts.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(fetchMock.mock.calls[0][0]).toContain("/squad/v1/catalog/agents");
  });
});

describe("listProfiles", () => {
  it("busca os perfis do corpus e devolve o array", async () => {
    const fetchMock = stubFetch(() => ({ json: async () => [{ id: "p1" }, { id: "p2" }] }));
    const profiles = await listProfiles();
    expect(profiles.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(fetchMock.mock.calls[0][0]).toContain("/catalog/profiles");
  });

  it("passa o token quando fornecido", async () => {
    const fetchMock = stubFetch(() => ({ json: async () => [] }));
    await listProfiles("tok-123");
    const headers = (fetchMock.mock.calls[0][1] as RequestInit | undefined)?.headers;
    expect(new Headers(headers).get("Authorization")).toBe("Bearer tok-123");
  });
});

describe("listLibrarySquads", () => {
  it("busca os squads do corpus e devolve squads + orquestradores", async () => {
    const fetchMock = stubFetch(() => ({
      json: async () => ({
        squads: [{ id: "innovation-crew-v3", recipe: "ideation-workshop-v3" }],
        orchestrators: [{ id: "orch:innovation-crew-v3", name: "Orquestrador" }],
      }),
    }));
    const body = await listLibrarySquads();
    expect(body.squads.map((s) => s.id)).toEqual(["innovation-crew-v3"]);
    expect(body.orchestrators.map((o) => o.id)).toEqual(["orch:innovation-crew-v3"]);
    expect(fetchMock.mock.calls[0][0]).toContain("/catalog/library-squads");
  });

  it("nao chama a rota do seed — a antiga continua servindo Canvas/Triagem", async () => {
    const fetchMock = stubFetch(() => ({ json: async () => ({ squads: [], orchestrators: [] }) }));
    await listLibrarySquads();
    expect(fetchMock.mock.calls[0][0]).not.toContain("/catalog/squads?");
  });

  it("passa o token quando fornecido", async () => {
    const fetchMock = stubFetch(() => ({ json: async () => ({ squads: [], orchestrators: [] }) }));
    await listLibrarySquads("tok-123");
    const headers = (fetchMock.mock.calls[0][1] as RequestInit | undefined)?.headers;
    expect(new Headers(headers).get("Authorization")).toBe("Bearer tok-123");
  });
});

describe("listSquads", () => {
  it("lê os squads publicados, sem filtro de status", async () => {
    const fetchMock = stubFetch(() => ({ json: async () => [] }));
    await listSquads();
    expect(fetchMock.mock.calls[0][0]).toContain("/squad/v1/catalog/squads");
    expect(fetchMock.mock.calls[0][0]).not.toContain("status=");
  });
});

describe("getSquad", () => {
  it("lança em resposta não-ok (404)", async () => {
    stubFetch(() => ({ ok: false, status: 404 }));
    // apiFetch lança ApiError(status) — a asserção passa a olhar o status.
    await expect(getSquad("nope")).rejects.toMatchObject({ status: 404 });
  });
});

describe("getSquadEditCapability", () => {
  it("mapeia { granted } para boolean", async () => {
    stubFetch(() => ({ json: async () => ({ granted: false }) }));
    expect(await getSquadEditCapability()).toBe(false);
  });
});
