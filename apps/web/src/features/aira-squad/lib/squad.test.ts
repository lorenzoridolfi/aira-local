import { describe, expect, it } from "vitest";
import {
  memberSkillIds,
  skillArtifacts,
  squadExpertIds,
  squadFinalDeliverable,
  squadProcessDocs,
  squadSkillsFor,
} from "./squad";
import type { Expert, ExpertSkill, ExpertSquad } from "../types";

function makeSkill(id: string, files: string[]): ExpertSkill {
  return {
    id,
    name: id,
    description: "",
    icon: "interview",
    files: ["Habilidade.md"],
    folders: [{ name: "Ativos", files }],
  };
}

function makeExpert(id: string, skillIds: string[]): Expert {
  return {
    id,
    name: id,
    role: "",
    description: "",
    traits: [],
    sexo: "Feminino",
    idade: 30,
    tone: "blue",
    skills: skillIds.map((sid) => makeSkill(sid, [`${sid}.md`])),
  };
}

const E1 = makeExpert("e1", ["s1", "s2", "s3"]);
const E2 = makeExpert("e2", ["s4", "s5"]);
const GUEST = makeExpert("e9", ["s9"]);

const SQUAD: ExpertSquad = {
  id: "t1",
  name: "Time de teste",
  mission: "",
  leadId: "e1",
  leadTitle: "Design lead",
  members: [
    { expertId: "e1", skillIds: ["s1", "s2", "s3"] },
    { expertId: "e2", skillIds: ["s5"] },
  ],
  keywords: [],
};

describe("squadExpertIds", () => {
  it("retorna os ids dos membros na ordem do time", () => {
    expect(squadExpertIds(SQUAD)).toEqual(["e1", "e2"]);
  });
});

describe("memberSkillIds", () => {
  it("retorna o subconjunto habilitado do membro", () => {
    expect(memberSkillIds(SQUAD, "e2")).toEqual(["s5"]);
  });

  it("retorna vazio para quem não é membro", () => {
    expect(memberSkillIds(SQUAD, "e9")).toEqual([]);
  });
});

describe("squadSkillsFor", () => {
  it("filtra as habilidades do expert pelo subconjunto do time", () => {
    expect(squadSkillsFor(SQUAD, E2).map((s) => s.id)).toEqual(["s5"]);
  });

  it("mantém a ordem do catálogo do expert", () => {
    expect(squadSkillsFor(SQUAD, E1).map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
  });

  it("convidado (não membro) participa com todas as habilidades", () => {
    expect(squadSkillsFor(SQUAD, GUEST).map((s) => s.id)).toEqual(["s9"]);
  });
});

describe("skillArtifacts", () => {
  it("achata os arquivos das subpastas, sem os arquivos da raiz", () => {
    const skill = makeSkill("s1", ["roteiro.md", "mapa.fig"]);
    expect(skillArtifacts(skill)).toEqual(["roteiro.md", "mapa.fig"]);
  });
});

describe("squadFinalDeliverable", () => {
  it("o time gera 1 entregável final: a 1ª habilidade do lead no time", () => {
    const final = squadFinalDeliverable(SQUAD, [E1, E2]);
    expect(final?.expert.id).toBe("e1");
    expect(final?.skill.id).toBe("s1");
  });

  it("sem lead resolvível, retorna null", () => {
    expect(squadFinalDeliverable(SQUAD, [E2])).toBeNull();
  });
});

describe("squadProcessDocs", () => {
  it("gera 1 doc por habilidade ativa, excluindo o entregável final", () => {
    const docs = squadProcessDocs(SQUAD, [E1, E2], ["e1", "e2"]);
    expect(docs.map((d) => `${d.expert.id}/${d.skill.id}`)).toEqual([
      "e1/s2",
      "e1/s3",
      "e2/s5",
    ]);
  });

  it("convidado contribui com as habilidades do catálogo dele", () => {
    const docs = squadProcessDocs(SQUAD, [E1, E2, GUEST], ["e9"]);
    expect(docs.map((d) => d.skill.id)).toEqual(["s9"]);
  });

  it("sem entregável final resolvível, nenhuma habilidade é excluída", () => {
    // Lead "e1" fora do catálogo → squadFinalDeliverable devolve null e não há
    // o que subtrair: todas as habilidades ativas viram documentação.
    expect(squadFinalDeliverable(SQUAD, [E2])).toBeNull();
    const docs = squadProcessDocs(SQUAD, [E2], ["e2"]);
    expect(docs.map((d) => `${d.expert.id}/${d.skill.id}`)).toEqual(["e2/s5"]);
  });

  it("expert desativado não gera documentação", () => {
    const docs = squadProcessDocs(SQUAD, [E1, E2], ["e1"]);
    expect(docs.every((d) => d.expert.id === "e1")).toBe(true);
  });
});
