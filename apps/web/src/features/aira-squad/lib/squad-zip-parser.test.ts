import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { parseSquadZip } from "./squad-zip-parser";

const TEAM_MD = `---
name: test-squad
type: team
recipe: ideation-workshop
language: pt-BR
orchestrator:
  title: "Facilitador"
members:
  - agent: pesquisador-de-design
    role: researcher
  - agent: avaliador-critico
    role: critic
deliverables:
  readout: true
---
# Test Squad
`;

const AGENT_MD = `---
name: pesquisador-de-design
type: agent
archetype: expert
description: "Lente de empatia do usuário."
tensions: [avaliador-critico]
---
# Pesquisador

## Sua lente

**Você representa**: a voz do usuário final.
`;

function makeZip(files: Record<string, string>): Uint8Array {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([k, v]) => [k, strToU8(v)]),
    ),
  );
}

describe("parseSquadZip", () => {
  it("extrai squad e experts de um ZIP válido", () => {
    const buf = makeZip({
      "teams/test-squad/team.md": TEAM_MD,
      "library/agents/pesquisador-de-design.md": AGENT_MD,
    });
    const result = parseSquadZip(buf);
    expect(result.squad.name).toBe("test-squad");
    expect(result.squad.leadTitle).toBe("Facilitador");
    expect(result.squad.memberSlugs).toHaveLength(2);
    expect(result.squad.memberSlugs[0]).toEqual({
      agent: "pesquisador-de-design",
      role: "researcher",
    });
    expect(result.experts).toHaveLength(1);
    expect(result.experts[0].slug).toBe("pesquisador-de-design");
    expect(result.experts[0].archetype).toBe("expert");
    expect(result.experts[0].description).toBe("Lente de empatia do usuário.");
  });

  it("aceita ZIP com prefixo de pasta raiz", () => {
    const buf = makeZip({
      "meu-squad/_Testes/teams/test-squad/team.md": TEAM_MD,
      "meu-squad/_Testes/library/agents/pesquisador-de-design.md": AGENT_MD,
    });
    const result = parseSquadZip(buf);
    expect(result.squad.name).toBe("test-squad");
  });

  it("lança erro se team.md não encontrado", () => {
    const buf = makeZip({ "README.md": "hello" });
    expect(() => parseSquadZip(buf)).toThrow("team.md não encontrado");
  });

  it("retorna experts vazio se library/agents ausente", () => {
    const buf = makeZip({ "teams/test-squad/team.md": TEAM_MD });
    const result = parseSquadZip(buf);
    expect(result.experts).toHaveLength(0);
  });
});
