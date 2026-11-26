/**
 * Suíte do SquadCatalogProvider.
 *
 * O caso central é a contagem de requisições SOB `<React.StrictMode>` — é lá que o bug
 * vivia: o efeito cru anterior refazia as 4 leituras no segundo invoke (8 pedidos para
 * 4 endpoints), porque a flag `alive` do cleanup só descartava a resposta, nunca o
 * pedido. O `useFetch` corta o segundo disparo na chave `url::token::invalidateKey`.
 *
 * ⚠ Monta com `render()` + componente-sonda, NÃO com `renderHook({ wrapper })`.
 * Medido nesta suíte: sob `<StrictMode>`, `render()` invoca os efeitos 2x (como o
 * browser) e `renderHook` com wrapper invoca **1x**. Com `renderHook` o caso SQCF-1
 * passa contra o código ANTIGO — ou seja, verde provando nada. Não trocar de helper.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router";

import { apiFetch } from "@/lib/api";

import {
  isStudioPath,
  SquadCatalogProvider,
  useSquadCatalog,
  type SquadCatalog,
} from "./use-squad-catalog";
import type { Expert } from "../types";
import type { CatalogSquad, TriageScript } from "./squad-catalog";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

// Token mutável no escopo do mock (mesmo padrão de use-fetch.test.ts): permite o
// caso "sem sessão ainda", em que nenhuma leitura pode sair.
let token: string | null = "fake-token";
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: token }),
  // Cliente, não MJV: a quinta leitura do provider (o mapa da audiência, 21/09) fica
  // com `url = null` e as contagens de 4 e 8 chamadas seguem valendo. O mapa tem
  // teste próprio em `use-squad-audience.test.tsx`.
  useIsMJV: () => false,
}));
// Sem cliente escolhido: o `x-customer-id` (21/09) não entra na leitura da vitrine.
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({ deferred: false, customerHeaders: undefined, scopeKey: "" }),
}));

const apiFetchMock = vi.mocked(apiFetch);

const EXPERTS_PATH = "/squad/v1/catalog/agents";
const SQUADS_PATH = "/squad/v1/catalog/squads";
/* Não é lido: a v4 responde sempre 204. Fica aqui só para afirmar que não sai. */
const SUGGESTION_PATH = "/squad/v1/catalog/suggestion";
const TRIAGE_SCRIPT_PATH = "/squad/v1/session/triage";
const ALL_PATHS = [EXPERTS_PATH, SQUADS_PATH, TRIAGE_SCRIPT_PATH];

const EXPERTS = [{ id: "e1", name: "Ana" }] as unknown as Expert[];
const SQUADS = [
  { id: "s1", name: "Squad Um", status: "live", members: [{ expertId: "e1" }], engineSlug: "slug-1" },
  { id: "s2", name: "Squad Dois", status: "preview", members: [] },
] as unknown as CatalogSquad[];
const SCRIPT = {
  analysis: ["Lendo {prompt}"],
  match: ["Escolhendo {squad}"],
  finalize: ["Preparando"],
  checkpoint: "Entendi {prompt}. Confere?",
} as TriageScript;

/** Respostas por path. Cada caso sobrescreve só o que precisa. */
let responses: Record<string, () => Promise<unknown>>;

/** Último valor do contexto visto pela sonda. */
let latest: SquadCatalog;

function Probe() {
  latest = useSquadCatalog();
  return null;
}

/* Dentro de um Router, como no App: o provider pula a leitura da vitrine nas rotas do
   Squad Studio (`studio-estante-via-v3`), e para isso lê o pathname. */
const treeAt = (path: string) => (
  <StrictMode>
    <MemoryRouter initialEntries={[path]}>
      <SquadCatalogProvider>
        <Probe />
      </SquadCatalogProvider>
    </MemoryRouter>
  </StrictMode>
);
const tree = treeAt("/canvas");

/** Quantas vezes cada path foi pedido. Path ausente => 0. */
function callsByPath(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [path] of apiFetchMock.mock.calls) {
    counts[String(path)] = (counts[String(path)] ?? 0) + 1;
  }
  return counts;
}

beforeEach(() => {
  token = "fake-token";
  responses = {
    [EXPERTS_PATH]: () => Promise.resolve(EXPERTS),
    [SQUADS_PATH]: () => Promise.resolve(SQUADS),
    [TRIAGE_SCRIPT_PATH]: () => Promise.resolve(SCRIPT),
  };
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation((path: string) => {
    const respond = responses[String(path)];
    if (!respond) return Promise.reject(new Error(`path não mockado: ${path}`));
    return respond() as Promise<never>;
  });
});

describe("SquadCatalogProvider", () => {
  it("SQCF-1: pede cada endpoint UMA vez sob StrictMode (era 2x cada)", async () => {
    render(tree);

    await waitFor(() => expect(latest.loading).toBe(false));

    const counts = callsByPath();
    for (const path of ALL_PATHS) {
      expect(counts[path], `${path} foi pedido ${counts[path] ?? 0}x`).toBe(1);
    }
    expect(apiFetchMock).toHaveBeenCalledTimes(3);
  });

  it("SQCF-1: expõe os dados e os derivadores do catálogo", async () => {
    render(tree);

    await waitFor(() => expect(latest.loading).toBe(false));

    expect(latest.experts).toEqual(EXPERTS);
    expect(latest.squads).toEqual(SQUADS);
    expect(latest.liveSquads.map((s) => s.id)).toEqual(["s1"]);
    expect(latest.previewSquads.map((s) => s.id)).toEqual(["s2"]);
    expect(latest.triageScript).toEqual(SCRIPT);
    expect(latest.squadById("s1")?.name).toBe("Squad Um");
    expect(latest.expertById("e1")?.name).toBe("Ana");
    expect(latest.engineSlugOf("s1")).toBe("slug-1");
    expect(latest.error).toBeNull();
  });

  it("SQCF-4: sem accessToken não sai requisição e o catálogo fica em loading", async () => {
    token = null;

    render(tree);

    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(latest.loading).toBe(true);
    expect(latest.experts).toEqual([]);
    expect(latest.squads).toEqual([]);
    expect(latest.error).toBeNull();
  });

  it("SQCF-4: loading só cai quando as QUATRO leituras terminam", async () => {
    let releaseScript!: (script: TriageScript) => void;
    responses[TRIAGE_SCRIPT_PATH] = () =>
      new Promise<TriageScript>((resolve) => {
        releaseScript = resolve;
      });

    render(tree);

    // Três resolvidas, a quarta pendente: ainda carregando (tudo-ou-nada).
    await waitFor(() => expect(latest.experts).toEqual(EXPERTS));
    expect(latest.loading).toBe(true);
    expect(latest.triageScript).toBeNull();

    await act(async () => {
      releaseScript(SCRIPT);
    });

    await waitFor(() => expect(latest.loading).toBe(false));
    expect(latest.triageScript).toEqual(SCRIPT);
  });

  it("SQCF-5: falha em qualquer leitura vira Error, na ordem experts→squads→script", async () => {
    responses[SQUADS_PATH] = () => Promise.reject(new Error("squads caiu"));
    responses[TRIAGE_SCRIPT_PATH] = () => Promise.reject(new Error("script caiu"));

    render(tree);

    await waitFor(() => expect(latest.error).toBeInstanceOf(Error));
    // squads precede o script na ordem de precedência.
    expect(latest.error?.message).toBe("squads caiu");
    await waitFor(() => expect(latest.loading).toBe(false));
    expect(latest.squads).toEqual([]);
  });

  it("SQCF-6: refresh() re-dispara as 3 leituras, uma vez cada", async () => {
    render(tree);

    await waitFor(() => expect(latest.loading).toBe(false));
    expect(apiFetchMock).toHaveBeenCalledTimes(3);

    await act(async () => {
      latest.refresh();
    });

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(6));
    const counts = callsByPath();
    for (const path of ALL_PATHS) {
      expect(counts[path], `${path} foi pedido ${counts[path] ?? 0}x`).toBe(2);
    }
  });

  it("SQCF-7: a sugestão proativa nunca é pedida (a v4 responde sempre 204)", async () => {
    render(tree);

    await waitFor(() => expect(latest.loading).toBe(false));
    expect(callsByPath()[SUGGESTION_PATH]).toBeUndefined();
    expect(latest.error).toBeNull();
  });

  it("SQCF-8: o valor do contexto mantém a identidade quando nada mudou", async () => {
    const { rerender } = render(tree);

    await waitFor(() => expect(latest.loading).toBe(false));
    const before = latest;

    rerender(tree);

    // Identidade nova aqui = todo consumidor re-renderizando a cada render do provider.
    expect(latest).toBe(before);
    expect(latest.experts).toBe(before.experts);
  });

  /* EV3-02 + AV3-02: no Squad Studio os squads e os agentes vêm da v3, lidos pela
     estante e pelo compor; o script de triagem é do Canvas. Nenhuma
     das leituras sai. */
  it("EV3-02/AV3-02: em /canvas/studio/squads nenhuma leitura do catálogo é pedida", async () => {
    render(treeAt("/canvas/studio/squads"));

    await waitFor(() => expect(latest.loading).toBe(false));

    const counts = callsByPath();
    expect(counts[SQUADS_PATH]).toBeUndefined();
    expect(counts[EXPERTS_PATH]).toBeUndefined();
    expect(counts[SUGGESTION_PATH]).toBeUndefined();
    expect(counts[TRIAGE_SCRIPT_PATH]).toBeUndefined();
    expect(latest.squads).toEqual([]);
    expect(latest.experts).toEqual([]);
    expect(latest.triageScript).toBeNull();
  });

  /* Spec `library-loading-requisicao-unica`, LLR-05: nas listas da biblioteca quem lê
     squads é o `LibraryView` — ler aqui também mandava a mesma requisição duas vezes. */
  it.each([
    "/canvas/library",
    "/canvas/library/squads",
    "/canvas/library/profiles",
    "/canvas/library/knowledge",
    "/canvas/library/sessions",
  ])("LLR-05: em %s o provider não pede squads; experts seguem sendo pedidos", async (path) => {
    render(treeAt(path));

    await waitFor(() => expect(latest.loading).toBe(false));

    expect(callsByPath()[SQUADS_PATH]).toBeUndefined();
    expect(callsByPath()[EXPERTS_PATH]).toBe(1);
    expect(latest.squads).toEqual([]);
    expect(latest.experts).toEqual(EXPERTS);
  });

  it("LLR-05: fora das listas da biblioteca (detalhe de sessão) squads seguem sendo pedidos", async () => {
    render(treeAt("/canvas/library/sessions/s-1"));

    await waitFor(() => expect(latest.loading).toBe(false));

    expect(callsByPath()[SQUADS_PATH]).toBe(1);
    expect(latest.squads).toEqual(SQUADS);
  });
});

describe("isStudioPath", () => {
  it("casa /canvas/studio e o que há abaixo dele, e só isso", () => {
    expect(isStudioPath("/canvas/studio")).toBe(true);
    expect(isStudioPath("/canvas/studio/squads")).toBe(true);
    expect(isStudioPath("/canvas/studio/squads/x/agents")).toBe(true);
    expect(isStudioPath("/canvas/studiox")).toBe(false);
    expect(isStudioPath("/canvas/library/squads")).toBe(false);
    expect(isStudioPath("/canvas")).toBe(false);
  });
});
