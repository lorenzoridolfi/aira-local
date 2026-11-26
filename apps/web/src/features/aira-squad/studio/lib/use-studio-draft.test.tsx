/**
 * useStudioDraft — o contrato F1/F2 no hook: editar suja, salvar com erro NÃO
 * grava (e devolve o Resultado), salvar limpo grava squad+receita no store e
 * limpa o dirty. Roda sobre a fixture real via StudioProvider.
 */

import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";

import { loadStudioCorpus } from "./studio-fixture";
import { StudioProvider, squadBySlug, useStudioStore } from "./studio-store";
import { useStudioDraft } from "./use-studio-draft";

const corpus = loadStudioCorpus();
const alvo = corpus.squads.find((s) => s.recipeSlug === "opportunity-committee")!;

function wrapper({ children }: { children: ReactNode }) {
  return <StudioProvider>{children}</StudioProvider>;
}

/** Hook composto: o draft + uma janela para o store (pra afirmar a gravação). */
function useHarness(slug: string | undefined) {
  const draft = useStudioDraft(slug);
  const { state } = useStudioStore();
  return { draft, state };
}

describe("useStudioDraft", () => {
  it("nasce do store, limpo, com a validação viva já calculada", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    expect(result.current.draft.squad?.slug).toBe(alvo.slug);
    expect(result.current.draft.dirty).toBe(false);
    // O corpus real fecha sem erro; a recomendação de participação pode existir.
    expect(result.current.draft.achados.blocked).toBe(false);
  });

  it("editar suja o rascunho SEM tocar o store", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    act(() => {
      result.current.draft.setSquad((s) => ({ ...s, description: "editada" }));
    });
    expect(result.current.draft.dirty).toBe(true);
    expect(result.current.draft.squad?.description).toBe("editada");
    expect(squadBySlug(result.current.state, alvo.slug)?.description).toBe(alvo.description);
  });

  it("salvar com ERRO devolve o Resultado e não grava (F1)", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    act(() => {
      // Agente num assento que o processo não declara é erro.
      result.current.draft.setSquad((s) => ({
        ...s,
        members: [...s.members, { role: "fantasma", agentSlug: "analista", dossierSlug: null, ordinal: 99 }],
      }));
    });
    let resultado!: ReturnType<typeof result.current.draft.save>;
    act(() => {
      resultado = result.current.draft.save();
    });
    expect(resultado.blocked).toBe(true);
    expect(result.current.draft.dirty).toBe(true);
    expect(squadBySlug(result.current.state, alvo.slug)?.members.length).toBeGreaterThan(0);
  });

  it("salvar limpo grava squad E receita, limpa dirty e registra savedAt (F2: warning não bloqueia)", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    act(() => {
      result.current.draft.setSquad((s) => ({ ...s, description: "salva no painel" }));
      result.current.draft.setRecipe((r) => ({
        ...r,
        phases: r.phases.map((p, i) =>
          i === 0 ? { ...p, spec: { ...p.spec, name: "Setup revisto" } } : p,
        ),
      }));
    });
    let resultado!: ReturnType<typeof result.current.draft.save>;
    act(() => {
      resultado = result.current.draft.save();
    });
    expect(resultado.blocked).toBe(false);
    expect(result.current.draft.dirty).toBe(false);
    expect(result.current.draft.savedAt).toBeTruthy();
    const salvo = squadBySlug(result.current.state, alvo.slug)!;
    expect(salvo.description).toBe("salva no painel");
    expect(salvo.origin).toBe("panel");
    const receita = result.current.state.recipes.find((r) => r.slug === alvo.recipeSlug)!;
    expect(receita.phases[0].spec.name).toBe("Setup revisto");
  });

  it("trocar de slug reseta o rascunho", () => {
    const outro = corpus.squads.find((s) => s.slug !== alvo.slug)!;
    const { result, rerender } = renderHook(({ slug }) => useHarness(slug), {
      wrapper,
      initialProps: { slug: alvo.slug },
    });
    act(() => {
      result.current.draft.setSquad((s) => ({ ...s, description: "suja" }));
    });
    rerender({ slug: outro.slug });
    expect(result.current.draft.squad?.slug).toBe(outro.slug);
    expect(result.current.draft.dirty).toBe(false);
  });

  it("slug desconhecido devolve squad null (o ComposeView mostra o NotFound)", () => {
    const { result } = renderHook(() => useHarness("nao-existe"), { wrapper });
    expect(result.current.draft.squad).toBeNull();
  });
});

/* Desfazer/refazer (spec de 03/09, §7): manipulação direta sem desfazer é
   armadilha. O anel guarda o par {squad, recipe} anterior a cada escrita —
   `setSquad`, `setRecipe`, `switchRecipe` — e anda nele nos dois sentidos. */
describe("useStudioDraft — desfazer e refazer", () => {
  const descricao = (r: { current: ReturnType<typeof useHarness> }) => r.current.draft.squad?.description;
  const escreve = (r: { current: ReturnType<typeof useHarness> }, texto: string) =>
    act(() => {
      r.current.draft.setSquad((s) => ({ ...s, description: texto }));
    });

  it("desfazer volta um passo por escrita, e refazer reaplica", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    expect(result.current.draft.canUndo).toBe(false);
    expect(result.current.draft.canRedo).toBe(false);

    escreve(result, "um");
    escreve(result, "dois");
    expect(result.current.draft.canUndo).toBe(true);

    act(() => result.current.draft.undo());
    expect(descricao(result)).toBe("um");
    act(() => result.current.draft.undo());
    expect(descricao(result)).toBe(alvo.description);
    // De volta ao original — mas o rascunho DIVERGIU do store no meio, e o
    // desfazer é uma escrita como as outras: continua sujo.
    expect(result.current.draft.dirty).toBe(true);
    expect(result.current.draft.canUndo).toBe(false);
    expect(result.current.draft.canRedo).toBe(true);

    act(() => result.current.draft.redo());
    expect(descricao(result)).toBe("um");
    act(() => result.current.draft.redo());
    expect(descricao(result)).toBe("dois");
    expect(result.current.draft.canRedo).toBe(false);
  });

  it("escrever depois de desfazer descarta o futuro", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    escreve(result, "um");
    escreve(result, "dois");
    act(() => result.current.draft.undo());
    escreve(result, "três");
    expect(result.current.draft.canRedo).toBe(false);
    act(() => result.current.draft.undo());
    expect(descricao(result)).toBe("um");
  });

  it("o histórico é um anel de 50 passos", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    for (let i = 0; i < 60; i += 1) escreve(result, `v${i}`);
    let passos = 0;
    while (result.current.draft.canUndo) {
      act(() => result.current.draft.undo());
      passos += 1;
    }
    expect(passos).toBe(50);
    // Cinquenta passos atrás de v59 é v9; o que veio antes caiu do anel.
    expect(descricao(result)).toBe("v9");
  });

  it("a receita e a troca de processo entram no mesmo anel", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const nomeOriginal = result.current.draft.recipe!.phases[0].spec.name;
    act(() => {
      result.current.draft.setRecipe((r) => ({
        ...r,
        phases: r.phases.map((p, i) => (i === 0 ? { ...p, spec: { ...p.spec, name: "Fase revista" } } : p)),
      }));
    });
    act(() => result.current.draft.switchRecipe("crisis-committee"));
    expect(result.current.draft.squad?.recipeSlug).toBe("crisis-committee");

    act(() => result.current.draft.undo());
    expect(result.current.draft.squad?.recipeSlug).toBe(alvo.recipeSlug);
    expect(result.current.draft.recipe!.phases[0].spec.name).toBe("Fase revista");
    act(() => result.current.draft.undo());
    expect(result.current.draft.recipe!.phases[0].spec.name).toBe(nomeOriginal);
  });

  it("uma escrita que não muda nada não vira passo", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    act(() => {
      result.current.draft.setSquad((s) => s);
    });
    expect(result.current.draft.canUndo).toBe(false);
  });

  it("trocar de slug zera o histórico", () => {
    const outro = corpus.squads.find((s) => s.slug !== alvo.slug)!;
    const { result, rerender } = renderHook(({ slug }) => useHarness(slug), {
      wrapper,
      initialProps: { slug: alvo.slug },
    });
    escreve(result, "suja");
    expect(result.current.draft.canUndo).toBe(true);
    rerender({ slug: outro.slug });
    expect(result.current.draft.canUndo).toBe(false);
    expect(result.current.draft.canRedo).toBe(false);
  });
});

describe("useStudioDraft — set e o selo proposto", () => {
  const roleId = () => alvo.members[0].role;

  it("set grava squad e receita em UM passo do desfazer e liga o selo", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const antes = result.current.draft;
    act(() => {
      result.current.draft.set(
        { ...antes.squad!, name: "b" },
        { ...antes.recipe!, name: "r" },
        ["assento:x", "fase:y"],
      );
    });
    expect(result.current.draft.squad?.name).toBe("b");
    expect(result.current.draft.recipe?.name).toBe("r");
    expect([...result.current.draft.propostos]).toEqual(["assento:x", "fase:y"]);

    act(() => result.current.draft.undo());
    expect(result.current.draft.squad?.name).toBe(alvo.name);
    expect(result.current.draft.recipe?.name).toBe(antes.recipe?.name);
    expect(result.current.draft.propostos.size).toBe(0);
    expect(result.current.draft.canUndo).toBe(false);

    act(() => result.current.draft.redo());
    expect([...result.current.draft.propostos]).toEqual(["assento:x", "fase:y"]);
  });

  it("editar a peça proposta tira o selo dela, e só dela", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const d = result.current.draft;
    act(() => {
      d.set({ ...d.squad! }, { ...d.recipe! }, [`assento:${roleId()}`, "entregavel"]);
    });
    act(() => {
      result.current.draft.setSquad((s) => ({
        ...s,
        members: s.members.filter((m) => m.role !== roleId()),
      }));
    });
    expect([...result.current.draft.propostos]).toEqual(["entregavel"]);
  });

  it("trocar de processo tira o selo das fases", () => {
    const outra = corpus.recipes.find((r) => r.slug !== alvo.recipeSlug)!;
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const d = result.current.draft;
    act(() => {
      d.set({ ...d.squad! }, { ...d.recipe! }, ["fase:y", "assento:x"]);
    });
    act(() => result.current.draft.switchRecipe(outra.slug));
    expect([...result.current.draft.propostos]).toEqual(["assento:x"]);
  });

  it("trocar de slug zera o selo", () => {
    const outro = corpus.squads.find((s) => s.slug !== alvo.slug)!;
    const { result, rerender } = renderHook(({ slug }) => useHarness(slug), {
      wrapper,
      initialProps: { slug: alvo.slug },
    });
    const d = result.current.draft;
    act(() => {
      d.set({ ...d.squad! }, { ...d.recipe! }, ["assento:x"]);
    });
    rerender({ slug: outro.slug });
    expect(result.current.draft.propostos.size).toBe(0);
  });
});

/* Quick 032: trocar o template das fases sumia com a mesa. A regra (usuário, 07/10):
   depois da troca, a mesa é a soma dos sugeridos com os escolhidos à mão — os
   assentos vagos do template novo não entram. */
describe("useStudioDraft — trocar de processo mantém a mesa", () => {
  const outra = corpus.recipes.find((r) => r.slug === "crisis-committee")!;

  it("a mesa continua exatamente a mesma: mesmos membros, só os assentos ocupados", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const antes = result.current.draft.squad!.members;
    act(() => result.current.draft.switchRecipe(outra.slug));

    const { squad, recipe } = result.current.draft;
    expect(squad!.members).toEqual(antes);
    expect(new Set(recipe!.roles.map((r) => r.roleId))).toEqual(new Set(antes.map((m) => m.role)));
    // As fases são as do template novo.
    expect(recipe!.phases.map((p) => p.phaseId)).toEqual(outra.phases.map((p) => p.phaseId));
    const achados = result.current.draft.achados.achados.map((a) => a.message);
    expect(achados.some((m) => m.includes("não declara"))).toBe(false);
    expect(achados.some((m) => m.includes("está sem agente"))).toBe(false);
  });

  it("um agente escolhido à mão num assento novo continua na mesa", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const extra = { roleId: "escolhido-a-mao", archetype: "expert", hint: "", minCount: null, maxCount: null, ordinal: 99 };
    act(() => {
      result.current.draft.setRecipe((r) => ({ ...r, roles: [...r.roles, extra] }));
      result.current.draft.setSquad((s) => ({
        ...s,
        members: [...s.members, { role: extra.roleId, agentSlug: "analista", dossierSlug: null, ordinal: 99 }],
      }));
    });
    const total = result.current.draft.squad!.members.length;
    act(() => result.current.draft.switchRecipe(outra.slug));
    expect(result.current.draft.squad!.members).toHaveLength(total);
    expect(result.current.draft.recipe!.roles.some((r) => r.roleId === extra.roleId)).toBe(true);
  });

  it("as fases do template não falam com assento que não entrou", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    act(() => result.current.draft.switchRecipe(outra.slug));
    const assentos = new Set(result.current.draft.recipe!.roles.map((r) => r.roleId));
    const fora = outra.roles.map((r) => r.roleId).filter((id) => !assentos.has(id));
    for (const fase of result.current.draft.recipe!.phases) {
      for (const id of fora) {
        expect(fase.spec.participants).not.toContain(id);
        expect(Object.keys(fase.spec.tasks ?? {})).not.toContain(id);
        const lens = fase.spec.inject?.lens;
        if (Array.isArray(lens)) expect(lens).not.toContain(id);
      }
    }
  });

  it("mesa vazia: sem agente, sem assento — as fases do template chegam sem ninguém", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    act(() => {
      result.current.draft.setSquad((s) => ({ ...s, members: [] }));
    });
    act(() => result.current.draft.switchRecipe(outra.slug));
    expect(result.current.draft.recipe!.roles).toEqual([]);
    const papeis = new Set(outra.roles.map((r) => r.roleId));
    for (const fase of result.current.draft.recipe!.phases) {
      expect(fase.spec.participants.filter((id) => papeis.has(id))).toEqual([]);
    }
  });

  it("desfazer volta à receita anterior inteira", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const antes = result.current.draft.recipe;
    act(() => result.current.draft.switchRecipe(outra.slug));
    act(() => result.current.draft.undo());
    expect(result.current.draft.recipe).toBe(antes);
  });
});

describe("useStudioDraft — sem agente, sem assento", () => {
  it("remover o último agente de um assento tira o assento do processo e das fases", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const { roleId } = result.current.draft.recipe!.roles.find(
      (r) => result.current.draft.squad!.members.filter((m) => m.role === r.roleId).length === 1,
    )!;
    act(() => {
      result.current.draft.setSquad((s) => ({ ...s, members: s.members.filter((m) => m.role !== roleId) }));
    });
    const { recipe } = result.current.draft;
    expect(recipe!.roles.some((r) => r.roleId === roleId)).toBe(false);
    for (const fase of recipe!.phases) {
      expect(fase.spec.participants).not.toContain(roleId);
      expect(Object.keys(fase.spec.tasks ?? {})).not.toContain(roleId);
    }
    expect(result.current.draft.achados.achados.some((a) => a.message.includes("está sem agente"))).toBe(false);

    // Um passo só: desfazer devolve o agente E o assento.
    act(() => result.current.draft.undo());
    expect(result.current.draft.recipe!.roles.some((r) => r.roleId === roleId)).toBe(true);
  });

  it("assento novo sobrevive entre criar o papel e escalar o agente", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const novo = { roleId: "novo-assento", archetype: "expert", hint: "", minCount: null, maxCount: null, ordinal: 99 };
    act(() => {
      result.current.draft.setRecipe((r) => ({ ...r, roles: [...r.roles, novo] }));
    });
    expect(result.current.draft.recipe!.roles.some((r) => r.roleId === novo.roleId)).toBe(true);
  });

  it("a proposta com papel sem agente não traz o assento vago", () => {
    const { result } = renderHook(() => useHarness(alvo.slug), { wrapper });
    const d = result.current.draft;
    const vago = { roleId: "papel-sem-agente", archetype: "stakeholder", hint: "", minCount: null, maxCount: null, ordinal: 99 };
    const recipe = {
      ...d.recipe!,
      roles: [...d.recipe!.roles, vago],
      phases: d.recipe!.phases.map((p) => ({
        ...p,
        spec: { ...p.spec, participants: [...p.spec.participants, vago.roleId] },
      })),
    };
    act(() => d.set({ ...d.squad! }, recipe, []));
    const depois = result.current.draft.recipe!;
    expect(depois.roles.some((r) => r.roleId === vago.roleId)).toBe(false);
    for (const fase of depois.phases) expect(fase.spec.participants).not.toContain(vago.roleId);
  });
});
