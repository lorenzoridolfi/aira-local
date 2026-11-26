/**
 * Suíte do `useJsonLibrarySquads` (spec `squads-do-json-na-biblioteca`).
 *
 * O adapter não tem efeito nem estado: é função pura sobre um JSON importado. Por isso
 * chama direto, sem `render()` + sonda — o cuidado com StrictMode da suíte irmã
 * (`use-library-squads.test.tsx`) existe para pegar requisição duplicada, e aqui não há
 * requisição nenhuma. Os dois casos que precisam de OUTRO JSON usam `vi.doMock` +
 * import dinâmico, porque a lista é congelada no escopo do módulo.
 */

import { describe, it, expect, vi, afterEach } from "vitest";

import squadScreenData from "@/mocks/squad-screen-data.json";

import { squadFinalDeliverable } from "./squad";
import { useJsonLibrarySquads } from "./json-library-squads";

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("@/mocks/squad-screen-data.json");
  vi.restoreAllMocks();
});

describe("useJsonLibrarySquads", () => {
  it("expõe o mesmo contrato de LibrarySquads", () => {
    expect(Object.keys(useJsonLibrarySquads()).sort()).toEqual([
      "error",
      "loading",
      "orchestrators",
      "squads",
    ]);
  });

  it("nasce pronto: sem carregando e sem erro", () => {
    const { loading, error } = useJsonLibrarySquads();
    expect(loading).toBe(false);
    expect(error).toBeNull();
  });

  it("devolve os times do JSON na ordem do arquivo", () => {
    expect(useJsonLibrarySquads().squads.map((s) => s.id)).toEqual([
      "squad-opportunity-committee",
      "squad-impact-simulation",
    ]);
  });

  it("acrescenta engineSlug e recipe lidos do corpus", () => {
    const porId = new Map(useJsonLibrarySquads().squads.map((s) => [s.id, s]));
    expect(porId.get("squad-opportunity-committee")).toMatchObject({
      engineSlug: "opportunity-committee",
      recipe: "opportunity-committee",
    });
    expect(porId.get("squad-impact-simulation")).toMatchObject({
      engineSlug: "simulacao-de-impactos",
      recipe: "crisis-committee",
    });
  });

  it("devolve os experts do JSON como orchestrators, sem lead sintético", () => {
    const { orchestrators } = useJsonLibrarySquads();
    expect(orchestrators).toHaveLength(10);
    expect(orchestrators).toEqual(squadScreenData.experts);
    // O lead dos dois times sai daqui; sem ele o card renderiza sem lead, em silêncio.
    expect(orchestrators.map((e) => e.id)).toContain("facilitador");
    expect(orchestrators.map((e) => e.id)).not.toContain("orch:opportunity-committee");
  });

  it("preserva os campos de cada time exatamente como estão no JSON", () => {
    const doJson = new Map(squadScreenData.squads.map((s) => [s.id, s]));
    for (const squad of useJsonLibrarySquads().squads) {
      const origem = doJson.get(squad.id)!;
      expect(squad.name).toBe(origem.name);
      expect(squad.mission).toBe(origem.mission);
      expect(squad.leadId).toBe(origem.leadId);
      expect(squad.leadTitle).toBe(origem.leadTitle);
      expect(squad.members).toEqual(origem.members);
      expect(squad.keywords).toEqual(origem.keywords);
    }
  });

  it("não faz requisição ao endpoint do corpus", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    useJsonLibrarySquads();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("devolve a mesma referência entre chamadas", () => {
    const primeira = useJsonLibrarySquads();
    const segunda = useJsonLibrarySquads();
    expect(segunda.squads).toBe(primeira.squads);
    expect(segunda.orchestrators).toBe(primeira.orchestrators);
  });

  it("cobre o lead de todo time com um expert do próprio JSON", () => {
    /* O pool da aba Squads recebe estes experts por `orchestrators`; um `leadId` fora
       deles faz `experts.find` devolver `undefined` e o card renderiza sem lead, SEM erro
       — o mesmo bug silencioso que LibraryView.test.tsx:968 guarda do outro lado. */
    const { squads, orchestrators } = useJsonLibrarySquads();
    const ids = new Set(orchestrators.map((e) => e.id));
    for (const squad of squads) expect(ids).toContain(squad.leadId);
  });

  it("cobre todo membro declarado com um expert do próprio JSON", () => {
    const { squads, orchestrators } = useJsonLibrarySquads();
    const ids = new Set(orchestrators.map((e) => e.id));
    const membros = squads.flatMap((s) => s.members.map((m) => m.expertId));
    expect(membros.length).toBeGreaterThan(0);
    for (const expertId of membros) expect(ids).toContain(expertId);
  });

  it("conta o orquestrador como membro: 7 por time", () => {
    for (const squad of useJsonLibrarySquads().squads) {
      expect(squad.members).toHaveLength(7);
      expect(squad.members.map((m) => m.expertId)).toContain(squad.leadId);
    }
  });

  it("mantém o leadId do JSON, sem id sintético", () => {
    for (const squad of useJsonLibrarySquads().squads) {
      expect(squad.leadId).toBe("facilitador");
    }
  });

  it("elege o readout do time como entregável final, não o da ideação", () => {
    /* Com o lead fora de `members`, `squadSkillsFor` não escopa nada e a 1ª habilidade do
       CATÁLOGO do orquestrador (`readout-ideation`) viraria o entregável dos dois times. O
       recorte em `toOrchestrator` é o que impede isso. */
    const { squads, orchestrators } = useJsonLibrarySquads();
    const porId = new Map(squads.map((sq) => [sq.id, sq]));
    const final = (id: string) =>
      squadFinalDeliverable(porId.get(id)!, orchestrators)?.skill.id;
    expect(final("squad-opportunity-committee")).toBe("readout-opportunity-committee");
    expect(final("squad-impact-simulation")).toBe("readout-crisis-committee");
  });

  it("mantém o time de slug desconhecido, com engineSlug e recipe vazios", async () => {
    vi.doMock("@/mocks/squad-screen-data.json", () => ({
      default: {
        squads: [{ id: "squad-que-nao-existe", name: "Fora do corpus", members: [] }],
        experts: [],
      },
    }));
    const { useJsonLibrarySquads: comMock } = await import("./json-library-squads");
    const [squad] = comMock().squads;
    expect(squad.id).toBe("squad-que-nao-existe");
    expect(squad.engineSlug).toBe("");
    expect(squad.recipe).toBe("");
  });

  it("aguenta um JSON sem nenhum time", async () => {
    vi.doMock("@/mocks/squad-screen-data.json", () => ({
      default: { squads: [], experts: [] },
    }));
    const { useJsonLibrarySquads: comMock } = await import("./json-library-squads");
    expect(comMock().squads).toEqual([]);
    expect(comMock().error).toBeNull();
  });
});
