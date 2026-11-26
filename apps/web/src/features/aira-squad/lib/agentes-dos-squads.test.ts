import { describe, expect, it } from "vitest";
import type { Expert } from "../types";
import { agentesDosSquads, membrosDosSquads } from "./agentes-dos-squads";

const agente = (id: string) => ({ id, name: id }) as Expert;
const pool = [agente("analista"), agente("facilitador"), agente("regulador"), agente("fora")];

describe("membrosDosSquads", () => {
  it("junta membros e lead de todos os squads", () => {
    const membros = membrosDosSquads([
      { leadId: "facilitador", members: [{ expertId: "analista", skillIds: [] }] },
      { leadId: "", members: [{ expertId: "regulador", skillIds: [] }] },
    ]);
    expect([...membros].sort()).toEqual(["analista", "facilitador", "regulador"]);
  });
});

describe("agentesDosSquads", () => {
  it("só quem senta em algum squad, na ordem do pool", () => {
    const r = agentesDosSquads(pool, new Set(["regulador", "analista"]));
    expect(r.map((a) => a.id)).toEqual(["analista", "regulador"]);
  });
  it("sem squad, a lista fica vazia", () => {
    expect(agentesDosSquads(pool, new Set())).toEqual([]);
  });
  it("o criado nesta sessão entra mesmo sem squad, e uma vez só", () => {
    const novo = agente("novo");
    const r = agentesDosSquads(pool, new Set(["analista"]), [novo, agente("analista")]);
    expect(r.map((a) => a.id)).toEqual(["analista", "novo"]);
  });
});
