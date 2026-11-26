import { describe, expect, it } from "vitest";
import type { Audience } from "@/lib/audience";
import {
  audienceForDisplay,
  engineSlugOfSquad,
  filterClientOwnSquads,
  filterSquadsByContext,
  sortClientSquadsFirst,
} from "./filter-squads";

const MAPA: Record<string, Audience> = {
  geral: { tenantIds: [], allClients: true },
  "so-claro": { tenantIds: ["claro"], allClients: false },
};
const audienceOf = (slug: string) => MAPA[slug];
const itens = [{ slug: "geral" }, { slug: "so-claro" }, { slug: "interno" }, { slug: null }];
const slugOf = (i: { slug: string | null }) => i.slug;

describe("filterSquadsByContext", () => {
  it("quem não é MJV recebe a lista como veio (a API já recortou)", () => {
    const r = filterSquadsByContext(itens, slugOf, { isMjv: false, currentTenantId: "claro", audienceOf });
    expect(r).toHaveLength(4);
  });
  it("MJV sem cliente vê tudo, ao contrário dos Espaços", () => {
    const r = filterSquadsByContext(itens, slugOf, { isMjv: true, currentTenantId: null, audienceOf });
    expect(r).toHaveLength(4);
  });
  it("MJV com cliente vê como o cliente; sem slug conta como Geral", () => {
    const r = filterSquadsByContext(itens, slugOf, { isMjv: true, currentTenantId: "itau", audienceOf });
    expect(r.map(slugOf)).toEqual(["geral", null]);
    const c = filterSquadsByContext(itens, slugOf, { isMjv: true, currentTenantId: "claro", audienceOf });
    expect(c.map(slugOf)).toEqual(["geral", "so-claro", null]);
  });
});

describe("sortClientSquadsFirst", () => {
  it("com cliente, os squads dele vêm antes do Geral e do sem motor, na ordem de origem", () => {
    const r = sortClientSquadsFirst(itens, slugOf, { isMjv: true, currentTenantId: "claro", audienceOf });
    expect(r.map(slugOf)).toEqual(["so-claro", "geral", "interno", null]);
  });
  it("sem cliente, ou fora da MJV, a ordem não muda", () => {
    const semCliente = sortClientSquadsFirst(itens, slugOf, { isMjv: true, currentTenantId: null, audienceOf });
    expect(semCliente.map(slugOf)).toEqual(["geral", "so-claro", "interno", null]);
    const cliente = sortClientSquadsFirst(itens, slugOf, { isMjv: false, currentTenantId: "claro", audienceOf });
    expect(cliente.map(slugOf)).toEqual(["geral", "so-claro", "interno", null]);
  });
});

describe("filterClientOwnSquads", () => {
  it("com cliente, só os associados a ele: sem Geral, Interno nem sem motor", () => {
    const r = filterClientOwnSquads(itens, slugOf, { isMjv: true, currentTenantId: "claro", audienceOf });
    expect(r.map(slugOf)).toEqual(["so-claro"]);
    const itau = filterClientOwnSquads(itens, slugOf, { isMjv: true, currentTenantId: "itau", audienceOf });
    expect(itau).toEqual([]);
  });
  it("sem cliente, ou fora da MJV, a lista não muda", () => {
    expect(filterClientOwnSquads(itens, slugOf, { isMjv: true, currentTenantId: null, audienceOf })).toHaveLength(4);
    expect(filterClientOwnSquads(itens, slugOf, { isMjv: false, currentTenantId: "claro", audienceOf })).toHaveLength(4);
  });
});

describe("engineSlugOfSquad", () => {
  it("vitrine pelo engineSlug, loja pelo id, preview vazio é null", () => {
    expect(engineSlugOfSquad({ id: "hub-1", engineSlug: "geral" } as never)).toBe("geral");
    expect(engineSlugOfSquad({ id: "geral" } as never)).toBe("geral");
    expect(engineSlugOfSquad({ id: "hub-2", engineSlug: "" } as never)).toBeNull();
  });
});

describe("audienceForDisplay", () => {
  it("sem linha é Interno; sem slug é Geral", () => {
    expect(audienceForDisplay("interno", audienceOf)).toEqual({ tenantIds: [], allClients: false });
    expect(audienceForDisplay(null, audienceOf)).toEqual({ tenantIds: [], allClients: true });
    expect(audienceForDisplay("so-claro", audienceOf)).toEqual(MAPA["so-claro"]);
  });
});
