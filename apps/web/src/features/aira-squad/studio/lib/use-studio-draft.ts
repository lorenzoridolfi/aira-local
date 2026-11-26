/**
 * O rascunho de composição de um squad — o estado vivo do ComposeView.
 *
 * Cópia local de squad+receita (editar não vaza pro store até salvar), com:
 *  - `dirty` desde a primeira edição;
 *  - `achados` SEMPRE atuais (validação viva via memo — é o que acende socket
 *    e nó da árvore sem esperar um clique em Salvar);
 *  - `save()` = a semântica de F1/F2: ERRO bloqueia (nada grava, devolve o
 *    Resultado pra tela 6 abrir), recomendação NÃO (grava e devolve os
 *    warnings pra tela mostrar). Grava squad E receita — a receita é
 *    compartilhada, e a tela diz isso (faixa datada).
 *  - desfazer/refazer (spec de 03/09, §7): manipulação direta sem desfazer é
 *    armadilha. Cada escrita — `setSquad`, `setRecipe`, `switchRecipe`, `set` —
 *    empurra o par {squad, recipe} anterior num anel de 50; `undo`/`redo`
 *    andam nele. `set` grava squad E receita num passo só: é como uma
 *    proposta do assistente entra (2026-09-08), e um Ctrl+Z tem de tirá-la
 *    inteira.
 *  - `propostos`: as peças que a proposta escreveu e ninguém tocou (o selo
 *    "proposto" do plano). Qualquer escrita que toque a peça apaga o selo
 *    dela (`pecasTocadas`); trocar de processo apaga o das fases. Vai e volta
 *    com o desfazer, e some com o reset. Sinal de tela, não de manifesto.
 *
 * É um REDUCER puro, e não estados soltos, de propósito: duas escritas no mesmo
 * tick (o canvas faz isso — soltar um agente numa fase e abrir a fase) empilham
 * dois passos porque o reducer vê sempre o estado mais recente, e nenhum
 * updater precisa de efeito colateral (o StrictMode os roda duas vezes).
 *
 * Reset por slug: navegar pra outro squad recomeça do store, com o histórico
 * zerado. O rascunho não sobrevive a F5 — Trava 1; o StudioNotFound explica
 * esse regime.
 */

import { useCallback, useMemo, useReducer, useRef } from "react";

import { pecasTocadas } from "../plan/propostos";
import { papeisQueEsvaziaram, semAssentosVagos, semPapeis } from "./assentos-vagos";
import { loadModulosCorpus } from "./modulos";
import { recipeBySlug, squadBySlug, useStudioStore } from "./studio-store";
import { validateComposition } from "./studio-validate";
import type { Resultado, StudioRecipe, StudioSquad } from "./studio-types";
import { receitaDoSquad } from "./squad-ficha-v3";

export interface StudioDraft {
  squad: StudioSquad | null;
  recipe: StudioRecipe | null;
  dirty: boolean;
  /** ISO do último save DESTA sessão de edição (o "Salvo às" do header). */
  savedAt: string | null;
  /** Validação viva do rascunho — alimenta árvore e dialog. */
  achados: Resultado;
  setSquad: (updater: (atual: StudioSquad) => StudioSquad) => void;
  setRecipe: (updater: (atual: StudioRecipe) => StudioRecipe) => void;
  /** Aponta o squad para OUTRO processo do store (trocar / duplicar como novo).
      A mesa fica como está — sugeridos + escolhidos, sem os assentos vagos
      do processo novo (`comAMesaDoSquad`). */
  switchRecipe: (recipeSlug: string) => void;
  /** Grava o par de uma vez (um passo do desfazer) e liga o selo das peças
      propostas. É por aqui que uma proposta do assistente entra. */
  set: (squad: StudioSquad, recipe: StudioRecipe, propostos: string[]) => void;
  /** As peças propostas que ninguém tocou ainda (ids de `plan/propostos.ts`). */
  propostos: ReadonlySet<string>;
  /** Volta um passo no anel (squad E receita juntos). Nada a desfazer: no-op. */
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Salva se não houver erro. Devolve o Resultado da validação em qualquer caso. */
  /** Grava. Com `override`, grava um squad que o rascunho ainda não viu — para
      quem edita num buffer próprio e salva no mesmo clique. */
  save: (override?: StudioSquad) => Resultado;
  /** Grava mesmo com erro: é o "Salvar rascunho" do header (21/10), para
      quem para no meio com campo obrigatório em branco. Quem decide o ciclo de vida
      é o chamador; aqui só se grava. */
  saveDraft: () => Resultado;
}

const SEM_ACHADOS: Resultado = { blocked: false, achados: [] };

/** O "Do zero" do seletor de processo (veio do PC, 22/10): esvazia o processo do
    squad. Não é slug de receita, e o `\0` garante que nenhum slug colida com ele. */
export const PROCESSO_DO_ZERO = "\0do-zero";

/** Quantos passos o desfazer guarda. Mais que isso é memória por nada — cada
    passo é uma cópia rasa do squad e da receita. */
export const LIMITE_DO_HISTORICO = 50;

interface Snapshot {
  squad: StudioSquad;
  recipe: StudioRecipe;
  propostos: ReadonlySet<string>;
}

interface DraftState {
  squad: StudioSquad | null;
  recipe: StudioRecipe | null;
  dirty: boolean;
  savedAt: string | null;
  propostos: ReadonlySet<string>;
  passado: Snapshot[];
  futuro: Snapshot[];
}

type DraftAction =
  | { type: "reset"; squad: StudioSquad | null; recipe: StudioRecipe | null; savedAt: string | null }
  | { type: "squad"; updater: (atual: StudioSquad) => StudioSquad }
  | { type: "recipe"; updater: (atual: StudioRecipe) => StudioRecipe }
  | { type: "switch"; recipe: StudioRecipe }
  | { type: "set"; squad: StudioSquad; recipe: StudioRecipe; propostos: string[] }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "saved"; squad: StudioSquad; savedAt: string };

const VAZIO: DraftState = {
  squad: null,
  recipe: null,
  dirty: false,
  savedAt: null,
  propostos: new Set(),
  passado: [],
  futuro: [],
};

/** Uma escrita: o par anterior entra no anel, o futuro é descartado. Escrita
    que não muda nada (o updater devolveu o mesmo objeto) não vira passo.
    Sem `propostos` novo, a escrita apaga o selo das peças que ela tocou. */
function escreve(
  state: DraftState,
  squad: StudioSquad,
  recipe: StudioRecipe,
  propostos?: ReadonlySet<string>,
): DraftState {
  if (!state.squad || !state.recipe) return state;
  if (squad === state.squad && recipe === state.recipe) return state;
  const anterior: Snapshot = {
    squad: state.squad,
    recipe: state.recipe,
    propostos: state.propostos,
  };
  let selo = propostos;
  if (!selo) {
    const tocadas = pecasTocadas({ squad: state.squad, recipe: state.recipe }, { squad, recipe });
    selo =
      tocadas.size === 0
        ? state.propostos
        : new Set([...state.propostos].filter((id) => !tocadas.has(id)));
  }
  return {
    ...state,
    squad,
    recipe,
    dirty: true,
    propostos: selo,
    passado: [...state.passado.slice(-(LIMITE_DO_HISTORICO - 1)), anterior],
    futuro: [],
  };
}

/** O processo novo com a MESA do squad, e não com os assentos dele.
    Trocar de template troca as FASES; a mesa continua sendo a soma dos
    sugeridos com os escolhidos à mão (usuário, 07/10) — nem um a mais, nem
    um a menos. Por isso os assentos são os ocupados do processo antigo, e os
    vagos do template novo não entram: sem agente, sem assento (26/10, ver
    `assentos-vagos.ts`). Mesa vazia (squad em branco escolhendo o primeiro
    processo) é o mesmo caso: as fases chegam sem assento nenhum, e a mesa se
    monta escalando agentes.

    As fases do template falavam com os assentos dele; o que apontava para um
    assento que não entrou sai (`semPapeis`). */
function comAMesaDoSquad(
  nova: StudioRecipe,
  antiga: StudioRecipe | null,
  squad: StudioSquad,
): StudioRecipe {
  const ocupados = new Set(squad.members.map((m) => m.role));
  const roles = (antiga ?? nova).roles.filter((r) => ocupados.has(r.roleId));
  const mantidos = new Set(roles.map((r) => r.roleId));
  const fora = new Set(nova.roles.map((r) => r.roleId).filter((id) => !mantidos.has(id)));
  return { ...semPapeis(nova, fora), roles };
}

/** Escrita só na mesa: o assento que perdeu o último agente sai junto, do
    processo e das fases. */
function escreveMesa(state: DraftState, squad: StudioSquad): DraftState {
  if (!state.squad || !state.recipe) return state;
  return escreve(state, squad, semPapeis(state.recipe, papeisQueEsvaziaram(state.squad, squad)));
}

export function draftReducer(state: DraftState, action: DraftAction): DraftState {
  switch (action.type) {
    case "reset":
      /* O squad que já chega com assento vago (gravado antes da regra) abre sem
         ele; o banco se acerta no próximo salvar. */
      return {
        ...VAZIO,
        squad: action.squad,
        recipe:
          action.squad && action.recipe
            ? semAssentosVagos(action.squad, action.recipe)
            : action.recipe,
        savedAt: action.savedAt,
      };
    case "squad":
      return state.squad && state.recipe ? escreveMesa(state, action.updater(state.squad)) : state;
    case "recipe":
      return state.squad && state.recipe
        ? escreve(state, state.squad, action.updater(state.recipe))
        : state;
    case "switch":
      return state.squad
        ? escreve(
            state,
            { ...state.squad, recipeSlug: action.recipe.slug },
            comAMesaDoSquad(action.recipe, state.recipe, state.squad),
            /* Outro processo, outras fases: o selo delas não faz mais sentido. */
            new Set([...state.propostos].filter((id) => !id.startsWith("fase:"))),
          )
        : state;
    case "set":
      /* A proposta do motor pode trazer papel sem agente (o stakeholder que o
         acervo não tinha): ele não entra. */
      return state.squad && state.recipe
        ? escreve(
            state,
            action.squad,
            semAssentosVagos(action.squad, action.recipe),
            new Set(action.propostos),
          )
        : state;
    case "undo": {
      const alvo = state.passado[state.passado.length - 1];
      if (!alvo || !state.squad || !state.recipe) return state;
      /* Desfazer é uma escrita como as outras para o `dirty`: voltar ao
         original não devolve o rascunho ao store — ele divergiu no meio. */
      return {
        ...state,
        squad: alvo.squad,
        recipe: alvo.recipe,
        propostos: alvo.propostos,
        dirty: true,
        passado: state.passado.slice(0, -1),
        futuro: [
          ...state.futuro,
          { squad: state.squad, recipe: state.recipe, propostos: state.propostos },
        ],
      };
    }
    case "redo": {
      const alvo = state.futuro[state.futuro.length - 1];
      if (!alvo || !state.squad || !state.recipe) return state;
      return {
        ...state,
        squad: alvo.squad,
        recipe: alvo.recipe,
        propostos: alvo.propostos,
        dirty: true,
        passado: [
          ...state.passado,
          { squad: state.squad, recipe: state.recipe, propostos: state.propostos },
        ],
        futuro: state.futuro.slice(0, -1),
      };
    }
    case "saved":
      /* O store marca origin="panel" na gravação; espelha no rascunho local
         para o header/chip não divergirem até o próximo reset. O histórico
         fica: salvar não é uma escrita, e desfazer depois de salvar continua
         valendo (o rascunho volta a ficar sujo). */
      return { ...state, squad: action.squad, dirty: false, savedAt: action.savedAt };
  }
}

export function useStudioDraft(slug: string | undefined): StudioDraft {
  const { state, dispatch } = useStudioStore();

  const base = slug ? squadBySlug(state, slug) : null;
  const baseRecipe = base ? recipeBySlug(state, base.recipeSlug) : null;

  // Rascunho local, resetado quando o slug muda (ref compara o alvo).
  const alvoRef = useRef<string | undefined>(undefined);
  const [draft, aplicar] = useReducer(draftReducer, VAZIO);

  if (alvoRef.current !== slug) {
    // Reset SÍNCRONO no render (padrão de derived-state do React para "chave
    // mudou"): um useEffect deixaria um frame do rascunho anterior na tela.
    alvoRef.current = slug;
    aplicar({
      type: "reset",
      squad: base,
      recipe: baseRecipe,
      savedAt: slug ? (state.savedAtBySquad[slug] ?? null) : null,
    });
  }

  const squad = draft.squad ?? base;
  const recipe = draft.recipe ?? baseRecipe;

  const universe = useMemo(
    () => ({
      /* Os dois acervos, só depois de o servidor responder. Ver `agentesCarregados` e
         `dossiersCarregados` no store. */
      agentSlugs: state.agentesCarregados
        ? new Set(state.agents.map((a) => a.slug))
        : undefined,
      dossierSlugs: state.dossiersCarregados
        ? new Set(state.dossiers.map((d) => d.slug))
        : undefined,
      // Os componentes do entregável e quem os traz (07/09) — as regras do
      // entregável só rodam com este universo.
      modulos: { corpus: loadModulosCorpus(), agents: state.agents },
    }),
    [state.agents, state.agentesCarregados, state.dossiers, state.dossiersCarregados],
  );

  const achados = useMemo(
    () => (squad && recipe ? validateComposition(squad, recipe, universe) : SEM_ACHADOS),
    [squad, recipe, universe],
  );

  const setSquad = useCallback(
    (updater: (atual: StudioSquad) => StudioSquad) => aplicar({ type: "squad", updater }),
    [],
  );

  const setRecipe = useCallback(
    (updater: (atual: StudioRecipe) => StudioRecipe) => aplicar({ type: "recipe", updater }),
    [],
  );

  const switchRecipe = useCallback(
    (recipeSlug: string) => {
      /* "Do zero": um processo vazio, PRÓPRIO do squad (`receitaDoSquad`), para não
         esvaziar o processo que outros squads também rodam. A mesa fica, como na
         troca (quick 032); quem perder o assento aparece na validação viva. */
      if (recipeSlug === PROCESSO_DO_ZERO) {
        if (!squad) return;
        aplicar({
          type: "switch",
          recipe: {
            slug: receitaDoSquad(squad.slug),
            name: "",
            backbone: "",
            readoutTemplate: recipe?.readoutTemplate ?? null,
            roles: [],
            phases: [],
          },
        });
        return;
      }
      const nova = recipeBySlug(state, recipeSlug);
      if (nova) aplicar({ type: "switch", recipe: nova });
    },
    [state, squad, recipe],
  );

  const set = useCallback(
    (squad: StudioSquad, recipe: StudioRecipe, propostos: string[]) =>
      aplicar({ type: "set", squad, recipe, propostos }),
    [],
  );

  const undo = useCallback(() => aplicar({ type: "undo" }), []);
  const redo = useCallback(() => aplicar({ type: "redo" }), []);

  /* `override` grava um squad que o rascunho ainda não viu. É o caso de quem
     edita num buffer próprio e salva no mesmo clique (a ficha do squad, com
     "Editar conteúdo"): `setSquad` seguido de `save()` não funciona, porque o
     `save` leria o `squad` do closure, ainda sem a edição. Sem ele a ficha
     teria de gravar direto na loja e deixaria o `dirty` mentindo. */
  const gravar = useCallback(
    (alvo: StudioSquad, receita: StudioRecipe) => {
      const agora = new Date().toISOString();
      dispatch({ type: "squad/update", squad: alvo, savedAt: agora });
      /* O processo "Do zero" é do squad e a loja ainda não o tem: `create` não sobrescreve
         o que já existe, e o `update` grava em seguida. */
      dispatch({ type: "recipe/create", recipe: receita });
      dispatch({ type: "recipe/update", recipe: receita });
      aplicar({ type: "saved", squad: { ...alvo, origin: "panel" }, savedAt: agora });
    },
    [dispatch],
  );

  const save = useCallback(
    (override?: StudioSquad): Resultado => {
      const alvo = override ?? squad;
      if (!alvo || !recipe) return SEM_ACHADOS;
      const resultado = validateComposition(alvo, recipe, universe);
      if (resultado.blocked) return resultado; // erro bloqueia — nada grava (F1)
      gravar(alvo, recipe);
      return resultado;
    },
    [squad, recipe, universe, gravar],
  );

  const saveDraft = useCallback((): Resultado => {
    if (!squad || !recipe) return SEM_ACHADOS;
    gravar(squad, recipe);
    return validateComposition(squad, recipe, universe);
  }, [squad, recipe, universe, gravar]);

  return {
    squad,
    recipe,
    dirty: draft.dirty,
    savedAt: draft.savedAt,
    achados,
    setSquad,
    setRecipe,
    switchRecipe,
    set,
    propostos: draft.propostos,
    undo,
    redo,
    canUndo: draft.passado.length > 0,
    canRedo: draft.futuro.length > 0,
    save,
    saveDraft,
  };
}
