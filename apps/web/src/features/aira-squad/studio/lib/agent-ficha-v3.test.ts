/**
 * `AgentFicha` ⇄ `StudioAgent` — e, sobretudo, a rede contra a F-2.
 *
 * O teste que importa mais neste arquivo não é o de tradução de campo: é o
 * `round-trip preserva o que a tela não modela`. O `PUT` da v3 é substituição total, e o
 * defeito que se está evitando não dá erro nenhum — grava um corpo bem-formado com quatro
 * campos zerados. Sem esta asserção, nada acusaria.
 */

import { describe, expect, it } from "vitest";

import {
  agenteDaFicha,
  comDossies,
  corpoDoAgente,
  semDossie,
  vinculosComAProsa,
} from "./agent-ficha-v3";
import type { AgentFichaV3 } from "./agents-api";

/** Uma ficha COMPLETA, com os quatro campos que a tela não modela preenchidos. */
function ficha(over: Partial<AgentFichaV3> = {}): AgentFichaV3 {
  return {
    slug: "ana-costa",
    name: "Ana Costa",
    archetype: "expert",
    description: "Pesquisadora de mercado",
    persona: "# Quem sou\n\nEu olho o mercado.",
    tensions: ["bruno-dias"],
    uses_methods: true,
    uses_dossiers: true,
    uses_datasets: false,
    default_knowledge: ["setor-financeiro"],
    avatar_url: "/assets/experts-aira-squad/webp/avatars/ana-avatar.webp",
    group: "Pesquisa",
    traits: ["curiosa", "direta"],
    methods: [{ method_slug: "jobs-to-be-done", purpose: "enquadrar", modes: ["deep"], ordinal: 0 }],
    dossiers: [
      {
        dossier_slug: "setor-financeiro",
        slices: [
          { filename: "01-pix.md", purpose: "contexto" },
          { filename: "02-open.md", purpose: "regulação" },
        ],
      },
    ],
    version: 7,
    status: "published",
    updated_at: "2026-09-20T10:00:00",
    published_at: "2026-09-20T10:00:00",
    ...over,
  };
}

describe("agenteDaFicha", () => {
  it("traduz a identidade, o crachá e as tensões", () => {
    const a = agenteDaFicha(ficha());
    expect(a.slug).toBe("ana-costa");
    expect(a.name).toBe("Ana Costa");
    expect(a.archetype).toBe("expert");
    expect(a.description).toBe("Pesquisadora de mercado");
    expect(a.tensions).toEqual(["bruno-dias"]);
    expect(a.avatarUrl).toContain("ana-avatar.webp");
    expect(a.group).toBe("Pesquisa");
    expect(a.traits).toEqual(["curiosa", "direta"]);
  });

  it("`model` é sempre nulo — ele não sai do servidor", () => {
    /* A superfície aberta não lista provider nem modelo; a versão anterior o herda no
       `escrita._herdados`. `null` é o que a tela desenha como "definido pelo operador". */
    expect(agenteDaFicha(ficha()).model).toBeNull();
  });

  it("nulos do banco viram os vazios que a tela desenha", () => {
    const a = agenteDaFicha(
      ficha({ description: null, persona: null, avatar_url: null, group: null }),
    );
    expect(a.description).toBe("");
    expect(a.persona).toBe("");
    expect(a.avatarUrl).toBeUndefined();
    expect(a.group).toBeUndefined();
  });

  it("methods vira methodBindings — só a chave muda de nome", () => {
    expect(agenteDaFicha(ficha()).methodBindings).toEqual([
      { methodSlug: "jobs-to-be-done", purpose: "enquadrar", modes: ["deep"], ordinal: 0 },
    ]);
  });

  it("dossiers achata as fatias em `files`, e o propósito é o da primeira que tem um", () => {
    // A perda é declarada (TD-5): a tela mostra UM propósito por dossiê.
    expect(agenteDaFicha(ficha()).dossierBindings).toEqual([
      {
        dossierSlug: "setor-financeiro",
        files: ["01-pix.md", "02-open.md"],
        purpose: "contexto",
        ordinal: 0,
      },
    ]);
  });

  it("a ficha crua viaja junto, inteira", () => {
    const f = ficha();
    expect(agenteDaFicha(f)._cru).toBe(f);
  });
});

describe("corpoDoAgente", () => {
  it("tira os quatro metadados da versão", () => {
    // O corpo é `extra="forbid"`: mandá-los é 422.
    const corpo = corpoDoAgente(ficha()) as unknown as Record<string, unknown>;
    expect(corpo).not.toHaveProperty("version");
    expect(corpo).not.toHaveProperty("status");
    expect(corpo).not.toHaveProperty("updated_at");
    expect(corpo).not.toHaveProperty("published_at");
  });

  it("PRESERVA o que a tela não modela — a prova da F-2", () => {
    /* Este é o teste que justifica o `_cru` existir. Montar o corpo a partir do que a tela
       conhece gravaria `uses_* = false` e `default_knowledge = []` em silêncio, porque o
       `PUT` é substituição total e omitir é dizer "vazio". Um corpo bem-formado, sem erro
       nenhum, e quatro campos perdidos. */
    const corpo = corpoDoAgente(ficha(), { name: "Ana C." });
    expect(corpo.uses_methods).toBe(true);
    expect(corpo.uses_dossiers).toBe(true);
    expect(corpo.uses_datasets).toBe(false);
    expect(corpo.default_knowledge).toEqual(["setor-financeiro"]);
  });

  it("dossiers atravessa intacto, com o propósito de CADA fatia", () => {
    /* A via de volta não existe de propósito (TD-5): reconverter `dossierBindings` acharia
       um propósito só e apagaria o da segunda fatia. */
    expect(corpoDoAgente(ficha(), { name: "Ana C." }).dossiers).toEqual([
      {
        dossier_slug: "setor-financeiro",
        slices: [
          { filename: "01-pix.md", purpose: "contexto" },
          { filename: "02-open.md", purpose: "regulação" },
        ],
      },
    ]);
  });

  it("as edições entram por cima, e o resto fica como estava", () => {
    const corpo = corpoDoAgente(ficha(), {
      name: "Ana C.",
      description: "Outra linha",
      traits: ["direta"],
      group: "Estratégia",
    });
    expect(corpo.name).toBe("Ana C.");
    expect(corpo.description).toBe("Outra linha");
    expect(corpo.traits).toEqual(["direta"]);
    expect(corpo.group).toBe("Estratégia");
    expect(corpo.persona).toBe("# Quem sou\n\nEu olho o mercado.");
  });

  it("string vazia é edição, não omissão", () => {
    // Limpar a descrição precisa chegar ao banco; `??` só cai no cru quando é `undefined`.
    expect(corpoDoAgente(ficha(), { description: "" }).description).toBe("");
  });

  it("o slug vem do cru, nunca das edições", () => {
    /* Renomear NÃO é atualizar: o slug é a identidade que as arestas dos outros apontam
       por nome, e a rota responde 422 quando o corpo diverge do caminho. */
    expect(corpoDoAgente(ficha(), { slug: "outro-slug" }).slug).toBe("ana-costa");
  });

  it("methodBindings volta a ser methods quando a ficha edita o repertório", () => {
    const corpo = corpoDoAgente(ficha(), {
      methodBindings: [
        { methodSlug: "cinco-porques", purpose: "cavar", modes: [], ordinal: 0 },
      ],
    });
    expect(corpo.methods).toEqual([
      { method_slug: "cinco-porques", purpose: "cavar", modes: [], ordinal: 0 },
    ]);
  });

  it("método nas edições liga uses_methods — sem ele a sessão ignora o vínculo", () => {
    const corpo = corpoDoAgente(ficha({ uses_methods: false }), {
      methodBindings: [{ methodSlug: "swot", purpose: "", modes: [], ordinal: 0 }],
    });
    expect(corpo.uses_methods).toBe(true);
    expect(corpoDoAgente(ficha({ uses_methods: false }), { name: "Ana C." }).uses_methods).toBe(
      false,
    );
  });

  it("ida e volta sem edição nenhuma devolve o mesmo corpo", () => {
    const f = ficha();
    const a = agenteDaFicha(f);
    const corpo = corpoDoAgente(a._cru);
    const { version: _v, status: _s, updated_at: _u, published_at: _p, ...esperado } = f;
    expect(corpo).toEqual(esperado);
  });
});

describe("vínculos de dossiê editados na lista crua (23/10)", () => {
  const atuais = ficha().dossiers ?? [];

  it("vincular acrescenta o dossiê inteiro e mantém as fatias de quem já estava", () => {
    expect(comDossies(atuais, ["mercado", "setor-financeiro", "mercado"])).toEqual([
      ...atuais,
      { dossier_slug: "mercado", slices: [] },
    ]);
  });

  it("desvincular tira só aquele dossiê", () => {
    const dois = comDossies(atuais, ["mercado"]);
    expect(semDossie(dois, "setor-financeiro")).toEqual([{ dossier_slug: "mercado", slices: [] }]);
  });

  it("a lista editada substitui a do cru no corpo; sem ela, o cru atravessa", () => {
    const editada = semDossie(atuais, "setor-financeiro");
    expect(corpoDoAgente(ficha(), {}, { dossiers: editada }).dossiers).toEqual([]);
    expect(corpoDoAgente(ficha(), {}).dossiers).toEqual(atuais);
  });
});

describe("vinculosComAProsa", () => {
  const atual = { methodSlug: "swot", purpose: "riscos", modes: ["deep"], ordinal: 2 };

  it("acrescenta o método da prosa no fim, depois do maior ordinal", () => {
    expect(vinculosComAProsa([atual], ["cinco-porques"])).toEqual([
      atual,
      { methodSlug: "cinco-porques", purpose: "", modes: [], ordinal: 3 },
    ]);
  });

  it("não duplica o que já está vinculado nem o que a prosa cita duas vezes", () => {
    expect(vinculosComAProsa([atual], ["swot", "jtbd", "jtbd"])).toEqual([
      atual,
      { methodSlug: "jtbd", purpose: "", modes: [], ordinal: 3 },
    ]);
  });

  it("tirar o token da prosa não desvincula", () => {
    expect(vinculosComAProsa([atual], [])).toEqual([atual]);
  });
});
