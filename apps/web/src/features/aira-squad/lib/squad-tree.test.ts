import { describe, it, expect } from "vitest";
import {
  SQ,
  EX,
  SK,
  skillNodeId,
  FOLDER,
  FILE,
  PEX,
  PG,
  PUSER,
  openSquadIdOf,
  toggleTreeOpen,
  selectionToNodeId,
  selectionToAgentNodeId,
  selectionToAgentRootNodeId,
} from "./squad-tree";

describe("toggleTreeOpen — accordion exclusivo (Times: squad + expert)", () => {
  it("abrir um squad fecha os outros (exclusivo no topo)", () => {
    const open = new Set([SQ("a"), `${SQ("a")}/ex:e1`]);
    const next = toggleTreeOpen(open, SQ("b"));
    expect([...next]).toEqual([SQ("b")]);
  });

  it("fechar o squad zera toda a subárvore", () => {
    const open = new Set([SQ("a"), EX("a", "e1"), SK("a", "e1", "s1")]);
    expect(toggleTreeOpen(open, SQ("a")).size).toBe(0);
  });

  it("abrir um expert mantém o squad e fecha os outros experts", () => {
    const open = new Set([SQ("a"), EX("a", "e1"), SK("a", "e1", "s1")]);
    const next = toggleTreeOpen(open, EX("a", "e2"));
    const byName = (a: string, b: string) => a.localeCompare(b);
    expect([...next].sort(byName)).toEqual([SQ("a"), EX("a", "e2")].sort(byName));
  });

  it("Habilidades/skill/pasta são toggles independentes (não fecham irmãos)", () => {
    const open = new Set([SQ("a"), EX("a", "e1")]);
    const withSkill = toggleTreeOpen(open, SK("a", "e1", "s1"));
    expect(withSkill.has(SK("a", "e1", "s1"))).toBe(true);
    expect(withSkill.has(EX("a", "e1"))).toBe(true);
    const withFolder = toggleTreeOpen(withSkill, FOLDER(SK("a", "e1", "s1"), "Ativos"));
    expect(withFolder.has(SK("a", "e1", "s1"))).toBe(true);
    expect(withFolder.has(FOLDER(SK("a", "e1", "s1"), "Ativos"))).toBe(true);
  });

  it("fechar uma skill poda as pastas/arquivos dentro dela", () => {
    const skill = SK("a", "e1", "s1");
    const open = new Set([SQ("a"), EX("a", "e1"), skill, FOLDER(skill, "Ativos")]);
    const next = toggleTreeOpen(open, skill);
    expect(next.has(skill)).toBe(false);
    expect(next.has(FOLDER(skill, "Ativos"))).toBe(false);
    expect(next.has(EX("a", "e1"))).toBe(true);
  });
});

describe("toggleTreeOpen — topo exclusivo por tipo (Agentes)", () => {
  it("abrir um expert (pex:) fecha os outros experts", () => {
    const open = new Set([PEX("e1"), `${PEX("e1")}/skills`]);
    const next = toggleTreeOpen(open, PEX("e2"));
    expect([...next]).toEqual([PEX("e2")]);
  });

  it("abrir um expert NÃO fecha um grupo de persona aberto (tipos diferentes)", () => {
    const open = new Set([PG("g1")]);
    const next = toggleTreeOpen(open, PEX("e1"));
    expect(next.has(PG("g1"))).toBe(true);
    expect(next.has(PEX("e1"))).toBe(true);
  });

  it("abrir um grupo de persona fecha os outros grupos de persona", () => {
    const open = new Set([PG("g1")]);
    const next = toggleTreeOpen(open, PG("g2"));
    expect(next.has(PG("g1"))).toBe(false);
    expect(next.has(PG("g2"))).toBe(true);
  });
});

describe("openSquadIdOf", () => {
  it("devolve o squad aberto no topo, ignorando nós internos", () => {
    expect(openSquadIdOf(new Set([SQ("a"), EX("a", "e1")]))).toBe("a");
    expect(openSquadIdOf(new Set())).toBeNull();
  });
});

describe("selectionToNodeId (Times)", () => {
  it("squad → sq:<id> (independe do squad aberto)", () => {
    expect(selectionToNodeId({ kind: "squad", squadId: "a" }, null)).toBe(SQ("a"));
  });

  it("expert/skill/artifact resolvem no contexto do squad aberto", () => {
    expect(selectionToNodeId({ kind: "expert", expertId: "e1" }, "a")).toBe(EX("a", "e1"));
    expect(selectionToNodeId({ kind: "skill", expertId: "e1", skillId: "s1" }, "a")).toBe(
      SK("a", "e1", "s1"),
    );
    expect(
      selectionToNodeId(
        { kind: "artifact", expertId: "e1", skillId: "s1", folder: "Ativos", file: "brief.md" },
        "a",
      ),
    ).toBe(FILE(FOLDER(SK("a", "e1", "s1"), "Ativos"), "brief.md"));
  });

  it("sem squad aberto, só o squad tem realce (expert/skill/artifact não)", () => {
    expect(selectionToNodeId({ kind: "expert", expertId: "e1" }, null)).toBeUndefined();
  });
});

describe("selectionToAgentNodeId (Agentes)", () => {
  it("expert/skill/artifact são endereçáveis no topo (sem contexto)", () => {
    expect(selectionToAgentNodeId({ kind: "expert", expertId: "e1" })).toBe(PEX("e1"));
    expect(
      selectionToAgentNodeId({ kind: "artifact", expertId: "e1", skillId: "s1", folder: null, file: "Habilidade.md" }),
    ).toBe(FILE(skillNodeId(PEX("e1"), "s1"), "Habilidade.md"));
  });

  it("persona-user mapeia para o nó da persona", () => {
    expect(selectionToAgentNodeId({ kind: "persona-user", personaGroupId: "g", userId: "7" })).toBe(
      PUSER("g", 7),
    );
  });

  /* A persona é a própria raiz (14/09): a coluna dos agentes lista a PESSOA, e
     acender o grupo não acenderia linha nenhuma. */
  it("a raiz da persona é ela mesma, não o grupo", () => {
    const selection = { kind: "persona-user", personaGroupId: "g", userId: "7" } as const;
    expect(selectionToAgentRootNodeId(selection)).toBe(PUSER("g", 7));
    expect(selectionToAgentRootNodeId(selection)).not.toBe(PG("g"));
  });

  it("squad não pertence à árvore de Agentes", () => {
    expect(selectionToAgentNodeId({ kind: "squad", squadId: "a" })).toBeUndefined();
  });
});
