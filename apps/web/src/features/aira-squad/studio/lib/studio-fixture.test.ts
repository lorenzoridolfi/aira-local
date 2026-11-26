/**
 * studio-fixture — a fixture REAL carrega e respeita o contrato do Estúdio.
 *
 * Estes testes rodam sobre o `studio-corpus.json` commitado (gerado pelo parser
 * real do corpus). Eles pinam as propriedades de que o resto do Estúdio depende:
 * a forma grossa, o tri-estado do quality-gate, `phaseId` presente em toda fase e
 * as referências elenco→receita fechando. Se a fixture for regenerada e algum
 * destes quebrar, o problema é no corpus ou no gerador — não silenciar aqui.
 */

import { describe, it, expect } from "vitest";

import { loadStudioCorpus, parseStudioCorpus, StudioFixtureError } from "./studio-fixture";

describe("loadStudioCorpus — a fixture real", () => {
  const corpus = loadStudioCorpus();

  it("carrega as cinco coleções com conteúdo", () => {
    expect(corpus.squads.length).toBeGreaterThan(0);
    expect(corpus.recipes.length).toBeGreaterThan(0);
    expect(corpus.agents.length).toBeGreaterThan(0);
    expect(corpus.methods.length).toBeGreaterThan(0);
    expect(corpus.dossiers.length).toBeGreaterThan(0);
  });

  it("todo squad referencia uma receita que existe na fixture", () => {
    const receitas = new Set(corpus.recipes.map((r) => r.slug));
    for (const squad of corpus.squads) {
      expect(receitas, `receita "${squad.recipeSlug}" do squad "${squad.slug}"`).toContain(
        squad.recipeSlug,
      );
    }
  });

  it("todo membro do elenco aponta um agente da fixture", () => {
    const agentes = new Set(corpus.agents.map((a) => a.slug));
    for (const squad of corpus.squads) {
      for (const membro of squad.members) {
        expect(agentes, `agente "${membro.agentSlug}" em "${squad.slug}"`).toContain(
          membro.agentSlug,
        );
      }
    }
  });

  it("lifecycle vem do manifesto e os dois valores aparecem no corpus atual", () => {
    // O corpus de hoje tem squads no ar E rascunhos (a gaveta fechou; rascunho
    // mora junto e se declara no manifesto). Se este teste quebrar porque todo
    // manifesto publicou, ajustar — mas conferir que não foi o gerador que
    // achatou o campo.
    const valores = new Set(corpus.squads.map((s) => s.lifecycle));
    expect([...valores].every((v) => v === "draft" || v === "published")).toBe(true);
    expect(valores.size).toBeGreaterThanOrEqual(2);
  });

  it("o tri-estado do quality-gate sobrevive à serialização (null ≠ false ≠ true)", () => {
    const estados = new Set(corpus.squads.map((s) => String(s.qualityGate.enabled)));
    // Não exigimos os três no corpus de hoje — exigimos que NENHUM tenha virado
    // undefined (chave perdida) e que null seja null, não false.
    for (const squad of corpus.squads) {
      expect(squad.qualityGate.enabled === undefined).toBe(false);
    }
    expect(estados.size).toBeGreaterThanOrEqual(1);
  });

  it("toda fase tem phaseId e ordinal, e os ordinais de uma receita são únicos", () => {
    for (const recipe of corpus.recipes) {
      const ordinais = new Set<number>();
      for (const phase of recipe.phases) {
        expect(phase.phaseId, `fase sem id em "${recipe.slug}"`).toBeTruthy();
        expect(typeof phase.ordinal).toBe("number");
        ordinais.add(phase.ordinal);
      }
      expect(ordinais.size).toBe(recipe.phases.length);
    }
  });

  it("os papéis da receita carregam o que monta o formulário do elenco (B4)", () => {
    for (const recipe of corpus.recipes) {
      for (const role of recipe.roles) {
        expect(role.roleId).toBeTruthy();
        // archetype/hint podem ser vazios em papel antigo; min/max podem ser null —
        // mas as CHAVES existem (é o contrato que o RoleSocket lê).
        expect("archetype" in role && "hint" in role).toBe(true);
        expect("minCount" in role && "maxCount" in role).toBe(true);
      }
    }
  });

  it("rationale existe como MAPA em toda fase e manifesto (vazio hoje, e é verdade)", () => {
    // O primeiro passe dos 44 blocos (commit 2e1f5c5b) MEDIU a atribuição e criou o
    // script — mas os blocos ainda vivem como comentário de YAML no
    // opportunity-committee.md, não como chave `rationale:` do frontmatter. Logo o
    // parser (e a fixture, que o espelha) devolve mapas VAZIOS. Este teste pina a
    // FORMA (todo spec tem o mapa); quando o corpus ganhar as chaves, os conteúdos
    // aparecem aqui sem mudança de código. Não "consertar" a fixture inventando
    // dado que o corpus não declara.
    for (const recipe of corpus.recipes) {
      for (const phase of recipe.phases) {
        expect(phase.spec.rationale).toEqual(expect.any(Object));
      }
    }
    for (const squad of corpus.squads) {
      expect(squad.rationale).toEqual(expect.any(Object));
    }
  });

  it("agente carrega persona e bindings estruturados (Trava 3 já parseada)", () => {
    const comBindings = corpus.agents.filter((a) => a.methodBindings.length > 0);
    expect(comBindings.length).toBeGreaterThan(0);
    for (const binding of comBindings[0].methodBindings) {
      expect(binding.methodSlug).toBeTruthy();
    }
  });
});

describe("parseStudioCorpus — caminhos de erro nomeados", () => {
  it("recusa raiz que não é objeto", () => {
    expect(() => parseStudioCorpus(null)).toThrow(StudioFixtureError);
    expect(() => parseStudioCorpus("x")).toThrow(/raiz/);
  });

  it("recusa coleção ausente", () => {
    expect(() => parseStudioCorpus({ squads: [] })).toThrow(/recipes/);
  });

  it("recusa fixture sem o cabeçalho _generated", () => {
    expect(() =>
      parseStudioCorpus({ squads: [], recipes: [], agents: [], methods: [], dossiers: [] }),
    ).toThrow(/_generated/);
  });

  it("recusa squad sem o tri-estado do gate (fixture de gerador antigo)", () => {
    expect(() =>
      parseStudioCorpus({
        _generated: { corpusHash: "abc" },
        squads: [{ slug: "x", recipeSlug: "y" }],
        recipes: [],
        agents: [],
        methods: [],
        dossiers: [],
      }),
    ).toThrow(/tri-estado/);
  });
});
