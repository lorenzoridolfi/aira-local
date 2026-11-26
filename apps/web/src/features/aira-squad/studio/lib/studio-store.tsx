/**
 * Store em memória do Estúdio — o "backend" das ondas 0–3 (Trava 1: a rota de
 * escrita do painel não existe; nada daqui persiste além da aba).
 *
 * Squads e processos vêm do banco (`GET /squad/v1/processes`, item 7.3, 31/10:
 * `useProcessosDoBanco` despacha `processos/loaded` quando a fronteira monta). A
 * fixture do corpus (`studio-fixture.ts`) só semeia a loja nos testes, que montam
 * as telas sem rede (`sementeDaLoja`). As mutações espelham o contrato das rotas futuras (§11 do plano):
 * quando elas nascerem, `studio-api.ts` troca o reducer por `apiFetch` e os
 * consumidores (hooks/telas) não mudam — é o mesmo desenho documentado em
 * `json-library-squads.ts` ("reverter é trocar um import").
 *
 * Padrão da casa: mesmo regime do CRUD em memória da LibraryView ("o backend é
 * read-only nesta onda"), só que com reducer — o Estúdio tem mutações compostas
 * (publicar anexa revisão E muda lifecycle) que setState espalhado esconderia.
 */

import {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type Dispatch,
  type ReactNode,
} from "react";

import { aplicarElo } from "../compose/sections/objective-chain";
import type { Audience } from "@/lib/audience";
import { ClienteDoStudioProvider } from "./cliente-do-studio";
import type { ArquivoDoModulo } from "./modulos";
import { loadStudioCorpus } from "./studio-fixture";
import type {
  StudioAgent,
  StudioCorpus,
  StudioDossier,
  StudioMethod,
  StudioRecipe,
  StudioRevision,
  StudioSquad,
} from "./studio-types";

export interface StudioState {
  squads: StudioSquad[];
  recipes: StudioRecipe[];
  agents: StudioAgent[];
  /** Já houve resposta de `GET /squad/v1/agents`?
   *
   * ⚠ Mesma razão do `dossiersCarregados`: separa "não há agente" de "o acervo ainda
   * não chegou". A diferença importa para a validação do compor — um assento que cita
   * um agente é ERRO no primeiro caso e silêncio no segundo. */
  agentesCarregados: boolean;
  methods: StudioCorpus["methods"];
  dossiers: StudioCorpus["dossiers"];
  /** Já houve resposta de `GET /squad/v1/dossiers`?
   *
   * ⚠ Existe para separar "o acervo está vazio" de "o acervo ainda não chegou". São
   * estados diferentes e a validação do compor depende da diferença: um assento que
   * cita um dossiê é ERRO no primeiro caso e silêncio no segundo. Sem esta linha, o
   * compor acusava "o dossiê X não existe no corpus" e bloqueava o publicar enquanto a
   * listagem estivesse a caminho — ou tivesse falhado. */
  dossiersCarregados: boolean;
  /** Histórico de revisões por squad — sintético até a publicação por squad
      existir no backend (a tabela real é por CORPUS; ver tela 7 e sua faixa). */
  revisionsBySquad: Record<string, StudioRevision[]>;
  /** "Salvo às" por slug (ISO) — alimenta o header do compor. */
  savedAtBySquad: Record<string, string>;
  /** A versão do banco (`GET /squad/v1/squad/{slug}`) que hidratou cada squad
      (spec `studio-compor-via-v3`, D-4): reabrir o squad só sobrescreve a loja
      quando o banco tem versão nova, e o salvo na aba sobrevive até lá. */
  versaoDoBancoPorSquad: Record<string, string>;
  /** Os squads criados nesta aba que o `Sugerir squad` gravou no banco
      (`squad/persisted`, 07/10). O conteúdo da loja É o que acabou de ir ao
      banco: o compor os trata como lidos de lá sem um GET (`useSquadDoBanco`),
      e não remonta no meio da sugestão. */
  persistidosNaAba: Record<string, true>;
  /** Os arquivos de módulo reescritos na ficha do componente (18/09), por slug e
      por arquivo. Em memória, como o resto da autoria; sem entrada, vale o texto
      do corpus (`modulos-corpus.json`). */
  modulosEditados: Record<string, Partial<Record<ArquivoDoModulo, string>>>;
  /** Os squads arquivados, por slug (porte do `a65fdb4` da flint-squads). Arquivar MARCA,
      não tira de `squads`: a fixture devolveria o squad no próximo F5, e restaurar o da
      loja precisa dele inteiro. Quem lista squad filtra por aqui (`semArquivados`). Os do
      banco chegam de `GET /squad/v1/squads/archived` (`arquivados/loaded`). */
  arquivados: Record<string, ArquivoDoSquad>;
  /** Os squads excluídos de vez nesta aba. A lista da v3 carregada antes da exclusão ainda
      os traz até a próxima leitura, e a fixture os devolve até o F5: quem lista esconde. */
  squadsExcluidos: Record<string, true>;
  /** Os agentes arquivados, por slug. Como nos squads, arquivar MARCA: a lista da aba vem
      de `/squad/v1/participants`, e quem lista agente filtra por aqui (`agenteVisivel`). */
  agentesArquivados: Record<string, ArquivoDoAgente>;
  /** Os agentes excluídos de vez nesta aba (o mesmo papel de `squadsExcluidos`). */
  agentesExcluidos: Record<string, true>;
  /** Sobe a cada gesto do arquivo de squads: é a chave que faz a estante da v3
      (`useStudioSquadsV3`) reler o banco, para um restaurado voltar e um excluído sair. */
  revisaoDoArquivo: number;
  /** Os acervos que alguma aba do estúdio já pediu (`recursos-da-aba.ts`). Só liga: a
      leitura liberada segue de pé ao sair da aba. */
  recursosLiberados: RecursosLiberados;
}

/** Os acervos que o compor lê sob demanda, por aba (o mapa é `recursos-da-aba.ts`). */
export type RecursoDoEstudio =
  | "agentes"
  | "metodos"
  | "dossies"
  | "participantes"
  | "gruposDePersona"
  | "squadsArquivados"
  | "agentesArquivados";

export type RecursosLiberados = Readonly<Record<RecursoDoEstudio, boolean>>;

export const NENHUM_RECURSO: RecursosLiberados = {
  agentes: false,
  metodos: false,
  dossies: false,
  participantes: false,
  gruposDePersona: false,
  squadsArquivados: false,
  agentesArquivados: false,
};

/** Um squad no arquivo. `noBanco` diz quem guarda o arquivamento: o banco (sobrevive ao
    F5) ou só esta aba, para o squad que o banco não conhece (fixture, criado na sessão). */
export interface ArquivoDoSquad {
  slug: string;
  name: string;
  description: string;
  archivedAt: string;
  noBanco: boolean;
}

/** Um agente no arquivo; `noBanco` como em `ArquivoDoSquad`. */
export interface ArquivoDoAgente {
  slug: string;
  name: string;
  description: string;
  archivedAt: string;
  noBanco: boolean;
}

/** Os squads fora do arquivo (nem arquivados nem excluídos): a lista de toda tela que
    mostra squad ativo ou rascunho. */
export function semArquivados(
  squads: readonly StudioSquad[],
  state: Pick<StudioState, "arquivados" | "squadsExcluidos">,
): StudioSquad[] {
  return squads.filter((s) => !(s.slug in state.arquivados) && !(s.slug in state.squadsExcluidos));
}

/** O agente aparece nas abas de autoria: nem arquivado nem excluído. */
export function agenteVisivel(
  state: Pick<StudioState, "agentesArquivados" | "agentesExcluidos">,
  slug: string,
): boolean {
  return !(slug in state.agentesArquivados) && !(slug in state.agentesExcluidos);
}

/** O squad que só o banco conhece, montado do arquivo: nome e descrição, sem elenco nem
    processo. Entra na aba Arquivados para poder ser restaurado ou excluído. */
export function squadDoArquivo(a: ArquivoDoSquad): StudioSquad {
  return {
    slug: a.slug,
    name: a.name,
    recipeSlug: "",
    description: a.description,
    language: "pt-BR",
    orchestratorTitle: "",
    lifecycle: "draft",
    origin: "git",
    synthesizerAgent: null,
    qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
    context: "",
    posture: [],
    rationale: {},
    members: [],
  };
}

/** A lista da aba Arquivados, por nome: os da loja inteiros, e os que só o banco conhece
    montados do arquivo. A coluna, a trilha e a grade leem daqui. */
export function soArquivados(
  squads: readonly StudioSquad[],
  arquivados: Record<string, ArquivoDoSquad>,
): StudioSquad[] {
  const daLoja = squads.filter((s) => s.slug in arquivados);
  const naLoja = new Set(daLoja.map((s) => s.slug));
  const soDoBanco = Object.values(arquivados)
    .filter((a) => !naLoja.has(a.slug))
    .map(squadDoArquivo);
  return [...daLoja, ...soDoBanco].sort((a, b) =>
    (a.name.trim() || a.slug).localeCompare(b.name.trim() || b.slug, "pt-BR"),
  );
}

export type StudioAction =
  | {
      type: "squad/duplicate";
      sourceSlug: string;
      newSlug: string;
      name: string;
      /** A decisão que a pessoa escreveu no diálogo de criar. Entra como o elo
          `decision` do Alvo da sessão da cópia, como em `squad/create`. */
      decisao?: string;
      /** A quem a cópia se destina ("Duplicar para outro cliente"). Ausente = a
          cópia nasce Interna: audiência NÃO se herda da origem, porque duplicar
          para si e duplicar para um cliente são intenções diferentes. */
      audience?: Audience;
    }
  | { type: "squad/create"; squad: StudioSquad; recipe: StudioRecipe }
  | { type: "squad/update"; squad: StudioSquad; savedAt: string }
  /* O squad aberto pelo compor, lido do banco: substitui o que a loja tiver
     para o slug (inclusive o da fixture) — upsert de squad E receita. */
  | { type: "squad/hydrate"; squad: StudioSquad; recipe: StudioRecipe; versao: string }
  /* Os processos do banco em lote (`GET /squad/v1/processes`, 31/10): o mesmo upsert do
     `squad/hydrate`, menos para o squad que a aba já hidratou ou gravou — a carga chega
     depois e não pode apagar a edição em curso. */
  | {
      type: "processos/loaded";
      itens: { squad: StudioSquad; recipe: StudioRecipe; versao: string }[];
    }
  /* O squad desta aba que o `Sugerir squad` acabou de gravar (07/10): sai o slug
     provisório (`deSlug`, com a receita dele), entra o do banco. */
  | {
      type: "squad/persisted";
      deSlug: string;
      deRecipeSlug: string;
      squad: StudioSquad;
      recipe: StudioRecipe;
      versao: string;
    }
  | { type: "recipe/update"; recipe: StudioRecipe }
  | { type: "recipe/create"; recipe: StudioRecipe }
  | { type: "squad/publish"; slug: string; revision: StudioRevision }
  /* Despublicado no banco: o squad volta a rascunho (o histórico fica). */
  | { type: "squad/unpublish"; slug: string }
  /* O acervo inteiro, como `GET /squad/v1/agents` o devolveu. SUBSTITUIÇÃO PURA — sem a
     preservação seletiva que o `dossiers/loaded` faz, porque o agente não tem campo
     preguiçoso equivalente ao `body` da slice: o resumo traz tudo que o card desenha. */
  | { type: "agents/loaded"; agents: StudioAgent[] }
  | { type: "agent/update"; agent: StudioAgent }
  | { type: "agent/create"; agent: StudioAgent }
  /* Desfaz um `agent/create` que ninguém confirmou: o agente novo nasce em
     branco na loja e abre em edição; Cancelar na ficha o tira de volta
     (11/09). Não é "excluir agente": o corpus é read-only e a tela não
     promete isso. */
  | { type: "agent/remove"; slug: string }
  /* A estante inteira, como `GET /squad/v1/methods` a devolveu. SUBSTITUI a coleção:
     a rota é a autoridade. Criar método é `POST` + recarga (`useEstanteDeMetodos`), e não
     uma ação daqui — o `method/create` em memória saiu em 01/10. */
  | { type: "methods/loaded"; methods: StudioMethod[] }
  /* O Salvar do detalhe do método (18/09): em memória, como o resto da autoria.
     O card no repositório do motor não muda. */
  | { type: "method/update"; method: StudioMethod }
  | { type: "modulo/arquivo"; slug: string; arquivo: ArquivoDoModulo; texto: string }
  /* O acervo inteiro, como `GET /squad/v1/dossiers` o devolveu. SUBSTITUI a
     coleção em vez de mesclar: a rota é a autoridade, e mesclar deixaria na
     tela um dossiê que o servidor já arquivou. */
  | { type: "dossiers/loaded"; dossiers: StudioDossier[] }
  /* O corpo de UMA slice, buscado sob demanda quando o documento abre. A
     listagem não traz `body` (27× mais bytes que o metadado), então ele chega
     aqui depois — e fica, para reabrir o mesmo documento não pedir de novo. */
  | { type: "slice/body-loaded"; dossierSlug: string; filename: string; body: string }
  /* O arquivo de squads (porte do `a65fdb4`). Os arquivados que o banco guarda
     (`GET /squad/v1/squads/archived`) substituem os do banco e mantêm os que só esta aba
     arquivou. */
  | { type: "arquivados/loaded"; arquivados: ArquivoDoSquad[] }
  | { type: "squad/archive"; arquivo: ArquivoDoSquad }
  | { type: "squad/restore"; slug: string }
  /* Exclui de vez: o squad sai do arquivo E da loja. A receita sai junto quando nenhum
     outro squad a usa. */
  | { type: "squad/remove"; slug: string }
  /* O arquivo de agentes, no molde do de squads. */
  | { type: "agentes-arquivados/loaded"; arquivados: ArquivoDoAgente[] }
  | { type: "agent/archive"; arquivo: ArquivoDoAgente }
  | { type: "agent/restore"; slug: string }
  /* Exclui de vez: sai do arquivo e entra nos excluídos. */
  | { type: "agent/purge"; slug: string }
  | { type: "recursos/liberar"; recursos: readonly RecursoDoEstudio[] };

/** A fixture só semeia nos testes: fora deles, quem traz squads e processos é o banco. */
const SEMEAR_DA_FIXTURE = import.meta.env.MODE === "test";

/**
 * A loja como nasce. `comFixture` (o padrão só nos testes) põe os squads e as receitas
 * da fixture; sem ela, as duas coleções nascem vazias e o banco as preenche.
 */
export function sementeDaLoja(comFixture: boolean): StudioState {
  const corpus = comFixture ? loadStudioCorpus() : null;
  return {
    squads: corpus?.squads ?? [],
    recipes: corpus?.recipes ?? [],
    /* VAZIO, e não `corpus.agents`: quem semeia esta coleção é a rota da v3
       (`useStudioAgents` despacha `agents/loaded`), não a fixture. Semear aqui faria a
       tela piscar o acervo do repositório antes de o do banco chegar — e os dois divergem
       assim que alguém cria um agente pelo painel. Mesmo raciocínio, e mesma data de
       validade, do `dossiers` logo abaixo. */
    agents: [],
    agentesCarregados: false,
    /* VAZIO, e não `corpus.methods`: quem semeia é a rota (`useEstanteDeMetodos` despacha
       `methods/loaded`), como em `agents` e `dossiers`. */
    methods: [],
    /* VAZIO, e não `corpus.dossiers`: desde o CRUD de dossiês quem semeia esta
       coleção é a rota (`useStudioDossiers` despacha `dossiers/loaded`), não a
       fixture. Semear aqui faria a tela piscar o acervo do repositório antes de
       o do banco chegar — e os dois divergem assim que alguém cria um dossiê
       pelo painel. A fixture continua VALIDANDO `dossiers` (ver
       `parseStudioCorpus`): o contrato do gerador não mudou. */
    dossiers: [],
    dossiersCarregados: false,
    revisionsBySquad: {},
    savedAtBySquad: {},
    versaoDoBancoPorSquad: {},
    persistidosNaAba: {},
    modulosEditados: {},
    arquivados: {},
    squadsExcluidos: {},
    agentesArquivados: {},
    agentesExcluidos: {},
    revisaoDoArquivo: 0,
    recursosLiberados: NENHUM_RECURSO,
  };
}

function seed(): StudioState {
  return sementeDaLoja(SEMEAR_DA_FIXTURE);
}

/** O mapa sem a chave `slug`. */
function sem<T>(mapa: Record<string, T>, slug: string): Record<string, T> {
  const { [slug]: _fora, ...resto } = mapa;
  return resto;
}

/** Troca o item de mesmo slug, ou acrescenta no fim. */
function upsert<T extends { slug: string }>(lista: T[], item: T): T[] {
  return lista.some((x) => x.slug === item.slug)
    ? lista.map((x) => (x.slug === item.slug ? item : x))
    : [...lista, item];
}

export function studioReducer(state: StudioState, action: StudioAction): StudioState {
  switch (action.type) {
    case "squad/duplicate": {
      const origem = state.squads.find((s) => s.slug === action.sourceSlug);
      if (!origem) return state;
      // A cópia GRAVA a linhagem (N2.5, PRD §6.6: "cópia guarda origem e
      // versão"): de qual squad veio e sob que revisão do corpus a cópia foi
      // feita. `originSlug` é linhagem — nada a ver com `origin: git|panel`
      // (quem escreveu). Rascunho do painel, como a rota real gravará.
      /* E LEVA O PROCESSO JUNTO. O PRD §4.3 é explícito: cópia entra "sem criar
         vínculo", porque "o time CONTÉM seu processo, mas apenas REFERENCIA seus
         agentes". Até 04/09 a cópia mantinha o `recipeSlug` da origem — então
         abrir a cópia e editar uma fase editava o processo da ORIGEM e o dos
         outros squads que o usavam (`crisis-committee` serve 4). O toast já
         prometia "a cópia não recebe atualizações da origem": era verdade para
         os campos do squad e falso justamente para o que mais se edita.
         `squad/create` já fazia isto certo — as duas portas de criação
         divergiam em silêncio. Agente continua sendo REFERÊNCIA: o elenco só
         copia o binding, nunca o card. */
      const processoDaOrigem = state.recipes.find((r) => r.slug === origem.recipeSlug);
      const recipeSlug = processoDaOrigem
        ? uniqueRecipeSlug(state, processoDaOrigem.slug)
        : origem.recipeSlug;
      const copia: StudioSquad = {
        ...origem,
        slug: action.newSlug,
        name: action.name,
        recipeSlug,
        /* Explícito, e não pelo `...origem`: sem esta linha a cópia herdaria a
           audiência de quem a originou, e duplicar um squad de um cliente o
           entregaria a ele sem ninguém ter pedido. */
        audience: action.audience ?? null,
        lifecycle: "draft",
        origin: "panel",
        originSlug: origem.slug,
        originRevision: loadStudioCorpus()._generated.corpusHash,
        members: origem.members.map((m) => ({ ...m })),
        posture: [...origem.posture],
        rationale: { ...origem.rationale },
        qualityGate: { ...origem.qualityGate },
        /* A decisão de quem copia SUBSTITUI a da origem (2026-09-10, fim do
           dia). O diálogo de criar prometia gravar a decisão nas duas saídas
           e só "Montar do zero" gravava: quem copiava respondia a pergunta,
           via a resposta sumir e respondia de novo no bloco 1. `aplicarElo`
           reescreve o `contextStrategic` só se ele foi derivado dos elos (ou
           está vazio); prosa autoral da origem fica. */
        ...(action.decisao?.trim()
          ? aplicarElo(origem, "decision", action.decisao.trim())
          : {}),
      };
      if (!processoDaOrigem) return { ...state, squads: [...state.squads, copia] };
      /* Fundo até o `spec`: é ele que a fase edita. Uma cópia rasa de `phases`
         daria dois squads escrevendo no mesmo objeto de fase — o mesmo defeito,
         um nível abaixo. */
      const processoDaCopia: StudioRecipe = {
        ...processoDaOrigem,
        slug: recipeSlug,
        roles: processoDaOrigem.roles.map((r) => ({ ...r })),
        phases: processoDaOrigem.phases.map((p) => ({
          ...p,
          spec: structuredClone(p.spec),
        })),
      };
      return {
        ...state,
        squads: [...state.squads, copia],
        recipes: [...state.recipes, processoDaCopia],
      };
    }
    case "squad/create": {
      /* Squad em branco NASCE COM RECEITA PRÓPRIA, e é por isso que a ação
         carrega as duas. Um manifesto sem receita não existe: `recipeSlug` é
         obrigatório e o compor resolve papéis e fases por ele — sem receita a
         tela cai no NotFound. Reaproveitar a receita de outro squad também não
         serve: as fases dela apareceriam prontas, e "começar do zero" pede a
         folha em branco dos dois lados. */
      return {
        ...state,
        squads: [...state.squads, action.squad],
        recipes: [...state.recipes, action.recipe],
      };
    }
    case "squad/update": {
      const jaExiste = state.squads.some((s) => s.slug === action.squad.slug);
      if (!jaExiste) return state;
      return {
        ...state,
        // Toda escrita do painel marca a procedência — é o que a coluna `origin`
        // existe para registrar (e o que protege a linha do espelho do ingest).
        squads: state.squads.map((s) =>
          s.slug === action.squad.slug ? { ...action.squad, origin: "panel" } : s,
        ),
        savedAtBySquad: { ...state.savedAtBySquad, [action.squad.slug]: action.savedAt },
      };
    }
    case "squad/hydrate": {
      const slug = action.squad.slug;
      if (state.versaoDoBancoPorSquad[slug] === action.versao) return state;
      /* Versão nova do banco vence o salvo na aba: o "Salvo às" era de outra
         versão e sai junto. */
      const { [slug]: _salvo, ...savedAtBySquad } = state.savedAtBySquad;
      return {
        ...state,
        squads: upsert(state.squads, action.squad),
        recipes: upsert(state.recipes, action.recipe),
        savedAtBySquad,
        versaoDoBancoPorSquad: { ...state.versaoDoBancoPorSquad, [slug]: action.versao },
      };
    }
    case "processos/loaded": {
      let squads = state.squads;
      let recipes = state.recipes;
      const versoes = { ...state.versaoDoBancoPorSquad };
      for (const { squad, recipe, versao } of action.itens) {
        if (squad.slug in state.versaoDoBancoPorSquad || squad.slug in state.persistidosNaAba) {
          continue;
        }
        squads = upsert(squads, squad);
        recipes = upsert(recipes, recipe);
        versoes[squad.slug] = versao;
      }
      return { ...state, squads, recipes, versaoDoBancoPorSquad: versoes };
    }
    case "squad/persisted": {
      const { deSlug, deRecipeSlug, squad, recipe } = action;
      return {
        ...state,
        squads: upsert(
          state.squads.filter((s) => s.slug !== deSlug),
          squad,
        ),
        recipes: upsert(
          state.recipes.filter((r) => r.slug !== deRecipeSlug),
          recipe,
        ),
        versaoDoBancoPorSquad: { ...state.versaoDoBancoPorSquad, [squad.slug]: action.versao },
        /* O provisório também: a URL só troca no render seguinte (o navigate do
           router é transição), e nesse intervalo o compor ainda está nele — sem
           a marca, o `useSquadDoBanco` iria ao banco atrás de um slug que não
           existe e o plano remontaria no meio da sugestão. Um squad novo que
           reusar o slug provisório é `local` antes de ser `persistido`. */
        persistidosNaAba: { ...state.persistidosNaAba, [squad.slug]: true, [deSlug]: true },
      };
    }
    case "recipe/update": {
      // A receita é COMPARTILHADA: editar as fases muda o que todos os squads
      // que a usam rodam — que é exatamente o estado de hoje no motor (a
      // publicação por squad é o que um dia isola; ver a faixa da tela 7).
      const existe = state.recipes.some((r) => r.slug === action.recipe.slug);
      if (!existe) return state;
      return {
        ...state,
        recipes: state.recipes.map((r) =>
          r.slug === action.recipe.slug ? action.recipe : r,
        ),
      };
    }
    case "recipe/create": {
      /* A cópia de um processo: nasce para um squad sair de um processo
         compartilhado sem mexer nos outros. Era o "Duplicar como novo" da barra
         do workflow, que saiu da tela em 2026-09-05 — a ação fica, sem gatilho
         de UI por ora. Como o agent/create, não sobrescreve — colidir com slug
         existente seria editar o processo dos outros por acidente; o chamador
         escolhe um slug livre. */
      if (state.recipes.some((r) => r.slug === action.recipe.slug)) return state;
      return { ...state, recipes: [...state.recipes, action.recipe] };
    }
    case "squad/publish": {
      return {
        ...state,
        squads: state.squads.map((s) =>
          s.slug === action.slug ? { ...s, lifecycle: "published" } : s,
        ),
        revisionsBySquad: {
          ...state.revisionsBySquad,
          [action.slug]: [action.revision, ...(state.revisionsBySquad[action.slug] ?? [])],
        },
      };
    }
    case "squad/unpublish": {
      return {
        ...state,
        squads: state.squads.map((s) =>
          s.slug === action.slug ? { ...s, lifecycle: "draft" } : s,
        ),
      };
    }
    case "recursos/liberar": {
      const novos = action.recursos.filter((r) => !state.recursosLiberados[r]);
      if (novos.length === 0) return state;
      const recursosLiberados = { ...state.recursosLiberados };
      for (const r of novos) recursosLiberados[r] = true;
      return { ...state, recursosLiberados };
    }
    case "agents/loaded":
      /* Substitui, não mescla: a rota é a autoridade, e mesclar deixaria na tela um
         agente que o servidor já arquivou. */
      return { ...state, agentesCarregados: true, agents: action.agents };
    case "agent/update": {
      return {
        ...state,
        agents: state.agents.map((a) =>
          a.slug === action.agent.slug ? { ...action.agent, origin: "panel" } : a,
        ),
      };
    }
    case "agent/create": {
      // create não sobrescreve: colidir com slug do corpus seria "editar" um
      // agente do git por acidente — o chamador confere unicidade antes.
      if (state.agents.some((a) => a.slug === action.agent.slug)) return state;
      return {
        ...state,
        agents: [...state.agents, { ...action.agent, origin: "panel" }],
      };
    }
    case "agent/remove": {
      // Só o que o painel criou: um agente do git não sai da loja pela tela.
      const alvo = state.agents.find((a) => a.slug === action.slug);
      if (!alvo || alvo.origin !== "panel") return state;
      return { ...state, agents: state.agents.filter((a) => a.slug !== action.slug) };
    }
    case "methods/loaded":
      return { ...state, methods: action.methods };
    case "method/update":
      return {
        ...state,
        methods: state.methods.map((m) => (m.slug === action.method.slug ? action.method : m)),
      };
    case "dossiers/loaded": {
      /* Os corpos já carregados SOBREVIVEM à recarga, e essa é a única parte desta
         ação que não é substituição pura. Sem isto, arquivar um documento qualquer
         (que recarrega o acervo) esvaziaria o painel do documento ABERTO ao lado —
         a listagem não traz `body`, então o campo voltaria `undefined` e a tela
         perderia o texto que estava mostrando.

         Só sobrevive o corpo cuja versão NÃO mudou: `updatedAt` diferente significa
         que alguém gravou aquele documento, e mostrar o texto antigo sob o carimbo
         novo é pior do que buscá-lo de novo. ⚠ Hoje a rota manda `updated_at` nulo
         por slice, então essa comparação sempre empata: quem troca o corpo depois de
         uma gravação desta aba é o `onSuccess` do `salvarDoc` (`use-studio-dossiers`). */
      const corpos = new Map<string, string>();
      for (const d of state.dossiers) {
        for (const s of d.slices) {
          if (s.body !== undefined) corpos.set(`${d.slug}/${s.filename}`, s.body);
        }
      }
      const anterior = new Map<string, string>();
      for (const d of state.dossiers) {
        for (const s of d.slices) anterior.set(`${d.slug}/${s.filename}`, s.updatedAt);
      }
      return {
        ...state,
        dossiersCarregados: true,
        dossiers: action.dossiers.map((d) => ({
          ...d,
          slices: d.slices.map((s) => {
            const chave = `${d.slug}/${s.filename}`;
            const corpo = corpos.get(chave);
            return corpo !== undefined && anterior.get(chave) === s.updatedAt
              ? { ...s, body: corpo }
              : s;
          }),
        })),
      };
    }
    case "slice/body-loaded": {
      /* Só o corpo entra — o resto da slice já veio da listagem. Reescrever a
         slice inteira aqui perderia `size` e `updatedAt`, que a resposta de
         corpo não carrega. */
      const alvo = state.dossiers.find((d) => d.slug === action.dossierSlug);
      if (!alvo) return state;
      return {
        ...state,
        dossiers: state.dossiers.map((d) =>
          d.slug === action.dossierSlug
            ? {
                ...d,
                slices: d.slices.map((s) =>
                  s.filename === action.filename ? { ...s, body: action.body } : s,
                ),
              }
            : d,
        ),
      };
    }
    case "arquivados/loaded": {
      const soDaAba = Object.values(state.arquivados).filter((a) => !a.noBanco);
      const arquivados: Record<string, ArquivoDoSquad> = {};
      for (const a of [...soDaAba, ...action.arquivados]) {
        if (!(a.slug in state.squadsExcluidos)) arquivados[a.slug] = a;
      }
      return { ...state, arquivados };
    }
    case "squad/archive":
      return {
        ...state,
        arquivados: { ...state.arquivados, [action.arquivo.slug]: action.arquivo },
        revisaoDoArquivo: state.revisaoDoArquivo + 1,
      };
    case "squad/restore":
      return {
        ...state,
        arquivados: sem(state.arquivados, action.slug),
        revisaoDoArquivo: state.revisaoDoArquivo + 1,
      };
    case "squad/remove": {
      /* Tudo que a loja guarda pelo slug sai junto: a exclusão devolve o slug ao acervo,
         e um squad novo com o mesmo nome não pode herdar a versão hidratada (o
         `squad/hydrate` a compararia e não carregaria nada), o "Salvo às" nem as
         revisões do antigo. */
      const alvo = state.squads.find((s) => s.slug === action.slug);
      const squads = state.squads.filter((s) => s.slug !== action.slug);
      const receitaEmUso = alvo && squads.some((s) => s.recipeSlug === alvo.recipeSlug);
      return {
        ...state,
        arquivados: sem(state.arquivados, action.slug),
        squadsExcluidos: { ...state.squadsExcluidos, [action.slug]: true },
        versaoDoBancoPorSquad: sem(state.versaoDoBancoPorSquad, action.slug),
        savedAtBySquad: sem(state.savedAtBySquad, action.slug),
        revisionsBySquad: sem(state.revisionsBySquad, action.slug),
        persistidosNaAba: sem(state.persistidosNaAba, action.slug),
        squads,
        recipes:
          alvo && !receitaEmUso
            ? state.recipes.filter((r) => r.slug !== alvo.recipeSlug)
            : state.recipes,
        revisaoDoArquivo: state.revisaoDoArquivo + 1,
      };
    }
    case "agentes-arquivados/loaded": {
      const soDaAba = Object.values(state.agentesArquivados).filter((a) => !a.noBanco);
      const agentesArquivados: Record<string, ArquivoDoAgente> = {};
      for (const a of [...soDaAba, ...action.arquivados]) {
        if (!(a.slug in state.agentesExcluidos)) agentesArquivados[a.slug] = a;
      }
      return { ...state, agentesArquivados };
    }
    case "agent/archive":
      return {
        ...state,
        agentesArquivados: { ...state.agentesArquivados, [action.arquivo.slug]: action.arquivo },
      };
    case "agent/restore":
      return { ...state, agentesArquivados: sem(state.agentesArquivados, action.slug) };
    case "agent/purge":
      return {
        ...state,
        agentesArquivados: sem(state.agentesArquivados, action.slug),
        agentesExcluidos: { ...state.agentesExcluidos, [action.slug]: true },
        agents: state.agents.filter((a) => a.slug !== action.slug),
      };
    case "modulo/arquivo": {
      /* O Salvar da ficha do componente. Quem chama já conferiu a sintaxe. */
      const atual = state.modulosEditados[action.slug] ?? {};
      return {
        ...state,
        modulosEditados: {
          ...state.modulosEditados,
          [action.slug]: { ...atual, [action.arquivo]: action.texto },
        },
      };
    }
  }
}

interface StudioContextValue {
  state: StudioState;
  dispatch: Dispatch<StudioAction>;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(studioReducer, undefined, seed);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  /* O cliente do seletor do header vive aqui, acima das rotas, pelo mesmo motivo da loja:
     o `ComposeView` desmonta a cada troca de squad (`cliente-do-studio.tsx`). */
  return (
    <StudioContext.Provider value={value}>
      <ClienteDoStudioProvider>{children}</ClienteDoStudioProvider>
    </StudioContext.Provider>
  );
}

export function useStudioStore(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) {
    throw new Error("useStudioStore precisa de um <StudioProvider> acima na árvore");
  }
  return ctx;
}

/**
 * O store quando ele PODE não existir — `null` fora do provider, sem levantar.
 *
 * É o caso da seção Dossiês: ela é a mesma tela para todo mundo, e a
 * AuthoringBoundary só monta o provider para quem tem a capability. Um consumidor
 * ali precisa perguntar "tem corpus?" em vez de assumir que sim.
 *
 * Não substitui `useStudioStore`: dentro das rotas de autoria a ausência do
 * provider é bug, e falhar alto continua sendo o certo lá.
 */
export function useStudioStoreOptional(): StudioContextValue | null {
  return useContext(StudioContext);
}

/**
 * A loja vista por um recorte, para uma subárvore (23/10): a aba do cliente lê os
 * agentes com a cópia dele no lugar do acervo (`agentesNaVisaoDoCliente`), e assim a
 * ficha, a grade e o repertório do agente falam da cópia sem cada um saber dela. Só a
 * LEITURA muda: o `dispatch` é o da loja, e quem grava na subárvore grava pelo slug
 * real (a cópia do agente se grava por `gravacaoDoAgenteDoCliente`). `ver` precisa ser
 * estável (`useCallback`), senão a subárvore recalcula a cada render.
 */
export function StudioVistaProvider({
  ver,
  children,
}: {
  ver: (state: StudioState) => StudioState;
  children: ReactNode;
}) {
  const ctx = useStudioStore();
  const value = useMemo(() => ({ state: ver(ctx.state), dispatch: ctx.dispatch }), [ctx, ver]);
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

/* ── Seletores puros (testáveis sem React) ─────────────────────────────────── */

export function squadBySlug(state: StudioState, slug: string): StudioSquad | null {
  return state.squads.find((s) => s.slug === slug) ?? null;
}

export function recipeBySlug(state: StudioState, slug: string): StudioRecipe | null {
  return state.recipes.find((r) => r.slug === slug) ?? null;
}

export function agentBySlug(state: StudioState, slug: string): StudioAgent | null {
  return state.agents.find((a) => a.slug === slug) ?? null;
}

/** Squads que escalam o agente — o "Squads que usam · N" do IdCard (pin 19). */
export function squadsUsingAgent(state: StudioState, agentSlug: string): StudioSquad[] {
  return state.squads.filter((s) => s.members.some((m) => m.agentSlug === agentSlug));
}

/** Squads que rodam a receita — o aviso de co-uso da tela de publicar. */
export function squadsUsingRecipe(state: StudioState, recipeSlug: string): StudioSquad[] {
  return state.squads.filter((s) => s.recipeSlug === recipeSlug);
}

/** Slug único para uma cópia: `base-copia`, com sufixo numérico se colidir. */
/** Os slugs de squad que um squad novo não pode tomar: os da loja E os do arquivo
    e da exclusão. Arquivar tira o squad da lista, mas o slug segue dele — e o
    compor manda para a lista quem abre um slug arquivado ou excluído, então um
    squad novo com esse slug abriria e voltaria na mesma hora. */
export function slugsDeSquadOcupados(state: StudioState): string[] {
  return [
    ...state.squads.map((s) => s.slug),
    ...Object.keys(state.arquivados),
    ...Object.keys(state.squadsExcluidos),
  ];
}

/** Slug livre a partir de uma base, sem sufixo de cópia — para o squad novo. */
export function freeSquadSlug(state: StudioState, base: string): string {
  return slugLivre(slugsDeSquadOcupados(state), base);
}

/** O slug do agente novo: `base`, ou `base-2`, `base-3`… até não colidir. */
export function freeAgentSlug(state: StudioState, base: string): string {
  return slugLivre(state.agents.map((a) => a.slug), base);
}

export function slugLivre(emUso: readonly string[], base: string): string {
  const existentes = new Set(emUso);
  if (!existentes.has(base)) return base;
  let n = 2;
  while (existentes.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function uniqueSquadSlug(state: StudioState, base: string): string {
  const existentes = new Set(slugsDeSquadOcupados(state));
  const candidato = `${base}-copia`;
  if (!existentes.has(candidato)) return candidato;
  let n = 2;
  while (existentes.has(`${candidato}-${n}`)) n += 1;
  return `${candidato}-${n}`;
}

/** Slug livre para a cópia de um processo: `base-copia`, com sufixo se colidir. */
export function uniqueRecipeSlug(state: StudioState, base: string): string {
  const existentes = new Set(state.recipes.map((r) => r.slug));
  const candidato = `${base}-copia`;
  if (!existentes.has(candidato)) return candidato;
  let n = 2;
  while (existentes.has(`${candidato}-${n}`)) n += 1;
  return `${candidato}-${n}`;
}

/** Cópia funda do processo, até o `spec`, que é o que a fase edita: uma cópia rasa de
    `phases` daria dois squads escrevendo no mesmo objeto de fase. `origem` guarda de
    qual processo do acervo a cópia veio (a cópia do squad do cliente, `copia-do-cliente`). */
export function copiarProcesso(processo: StudioRecipe, slug: string): StudioRecipe {
  return {
    ...processo,
    slug,
    origem: processo.origem ?? processo.slug,
    roles: processo.roles.map((r) => ({ ...r })),
    phases: processo.phases.map((p) => ({ ...p, spec: structuredClone(p.spec) })),
  };
}
