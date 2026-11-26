import { describe, expect, it } from "vitest";

import { PARTICIPANTES, urlDosParticipantes } from "./participants-api";

describe("urlDosParticipantes", () => {
  it("sem filtro, o caminho nu", () => {
    expect(urlDosParticipantes({})).toBe(PARTICIPANTES);
  });

  it("leva só os campos com valor, e `q` aparado", () => {
    const url = new URL(
      urlDosParticipantes({ kind: "persona", group_id: "g 1", q: "  ana  ", limit: 30, cursor: undefined }),
      "http://x",
    );
    expect(url.pathname).toBe(PARTICIPANTES);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      kind: "persona",
      group_id: "g 1",
      q: "ana",
      limit: "30",
    });
  });

  it("`q` só de espaços não entra; o cursor opaco vai codificado", () => {
    const url = urlDosParticipantes({ agent_class: "expert", q: "   ", cursor: "a+b/c=" });
    expect(url).toBe(`${PARTICIPANTES}?agent_class=expert&cursor=a%2Bb%2Fc%3D`);
  });
});
