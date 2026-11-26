/**
 * A ficha de um squad na v3 (`GET /squad/v1/squad/{slug}`) projetada para os
 * tipos do Estúdio — o compor abre o squad SÓ pelo banco (spec
 * `studio-compor-via-v3`, 25/09). A fixture `studio-corpus.json` nunca é fonte
 * do squad aberto.
 *
 * O squad leva uma receita PRÓPRIA (`${slug}-receita`, D-2): a ficha traz as
 * fases DO SQUAD, e hidratar a receita compartilhada da fixture
 * (`crisis-committee` serve 4 squads) mudaria o processo dos outros em
 * silêncio. O nome dela é o `recipe_origin` — o template de onde veio.
 *
 * O banco não guarda tudo que a fixture guarda: `fields`, `inject`, `units`…
 * da fase, e `judgeModel`/`grounding`/`samples`/`rationale` do squad. Esses
 * ficam nulos ou vazios — nada aqui inventa dado. Tarefa, teto, `consolidate` e
 * a pausa em três valores o banco guarda desde 28/09 (`studio-salvar-fases-v3`),
 * e `faseParaFicha` é o caminho de volta, que o `Continuar` do Processo grava.
 */

import type { ModuleFace } from '../compose/page/phase-module';
import { semAssentosVagos } from './assentos-vagos';
import { pausaDaFase, setPausa, type PausaDaFase } from '../compose/phase-run-mode';
import { quemEscreveDaFase } from '../compose/phase-writer';
import { escolhaDoLayout, type LayoutDoEntregavelV3 } from './deliverable-tabs';
import { novoId } from './roteiro-de-chat';
import type { PhaseSpec, StudioPhase, StudioRecipe, StudioSquad } from './studio-types';

/** `SquadFicha` de `api-ai-squad/src/v3/schemas.py`. */
export interface SquadFichaV3 {
  slug: string;
  name: string;
  description: string | null;
  language: string;
  orchestrator_title: string | null;
  context: string | null;
  posture: string[];
  backbone: string | null;
  recipe_origin: string | null;
  quality_gate_enabled: boolean;
  objective_goal: string | null;
  objective_decision: string | null;
  objective_truth: string | null;
  context_strategic: string | null;
  roles: {
    role_id: string;
    archetype: string | null;
    hint: string | null;
    min_count: number | null;
    max_count: number | null;
    ordinal: number;
  }[];
  phases: {
    phase_id: string;
    name: string | null;
    primitive: string | null;
    participants: string[];
    tasks: Record<string, unknown>;
    rounds: string[];
    slots: Record<string, unknown>;
    artifact: string | null;
    variant: string | null;
    gate: string | null;
    /** A fase pausa para o usuário? O `PausaDaFase` da tela, com o mesmo nome. */
    hitl: PausaDaFase;
    ordinal: number;
    /** A tarefa DA FASE; `tasks` é a nuance por assento. */
    task: string | null;
    /** Teto de palavras; nulo = calculado pela primitiva. */
    budget: number | null;
    consolidate: string | null;
    /** Quem escreve, como o painel mostra: slug do agente ou `orchestrator`.
        Só de leitura para quem consulta a tabela: a tela recalcula de
        `consolidate` + participantes. */
    writer: string | null;
    /** Quantos métodos do repertório de cada agente entram na fase (MET-16):
        nulo = todos · 0 = nenhum · N = até N. Opcional: a v4 anterior ao
        `v4_0009` não manda a chave, e ausente lê como nulo. */
    inject_methods?: number | null;
  }[];
  members: {
    agent_slug: string;
    role_id: string;
    dossier_slug: string | null;
    ordinal: number;
  }[];
  quality_gate_rubric: string | null;
  readout_template: string | null;
  synthesizer_fallback_agent_slug: string | null;
  /** As abas e os componentes que o autor escolheu (22/10, `v4_0013`); ausente ou `null` =
      o desenho do template. */
  deliverable_layout?: LayoutDoEntregavelV3 | null;
  /** O roteiro de chat que o autor validou (29/10, `v4_0020`): só as linhas validadas vivem
      no banco, e `fase` só no gate. Ausente = um motor anterior ao roteiro. */
  chat_script?: LinhaDoRoteiroV3[];
  version: number;
  /** `draft` | `published`. */
  status: string;
  updated_at: string;
  published_at: string | null;
  /** Procedência: `squads` | `squads-inprogress` | `recipe-template` | `panel`. */
  origin?: string;
}

/** Uma linha do roteiro de chat como o `PUT` e a ficha a têm (`ChatScriptLineIn`). */
export interface LinhaDoRoteiroV3 {
  momento: 'gate' | 'entrega';
  fase?: string | null;
  mensagem: string;
  esperado: string;
}

/** Onde o squad é ESCRITO (`PUT`; `DELETE` e `restore` também ficam no plural). */
export const v3SquadPath = (slug: string) => `/squad/v1/squads/${encodeURIComponent(slug)}`;

/** Onde a FICHA é lida: `GET /squad/v1/squad/{x}`, no singular (AD-19 do v4), e SEM o prefixo
    `squad-` do slug (AD-20): a página `/canvas/studio/squads/squad-novo` lê
    `/squad/v1/squad/novo`, e o v4 procura `squad-{x}` antes de `{x}`. O `GET` no plural
    responde 405 — por isso leitura e escrita têm caminhos separados; a escrita usa o slug
    inteiro. */
export const v3SquadFichaPath = (slug: string) =>
  `/squad/v1/squad/${encodeURIComponent(slug.replace(/^squad-/, ''))}`;

/** Uma fase como o `PUT` a recebe (`FaseDoSquad` de `v3/schemas.py`). */
export type FaseV3 = SquadFichaV3['phases'][number];

/** A identidade da versão lida — muda quando o banco tem versão nova (D-4). */
export const versaoDaFicha = (ficha: SquadFichaV3) => `${ficha.version}@${ficha.updated_at}`;

/** A receita própria do squad aberto pelo banco. */
export const receitaDoSquad = (slug: string) => `${slug}-receita`;

/** Só texto: `tasks`/`slots` são `dict[str, Any]` no banco e `Record<string, string>` na tela. */
function soTexto(valor: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(valor ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );
}

function faseDaFicha(fase: FaseV3): PhaseSpec {
  const spec: PhaseSpec = {
    name: fase.name ?? '',
    primitive: fase.primitive ?? '',
    variant: fase.variant,
    participants: [...fase.participants],
    task: fase.task ?? '',
    participation: null,
    tasks: soTexto(fase.tasks),
    rounds: [...fase.rounds],
    slots: soTexto(fase.slots),
    gate: fase.gate,
    hitl: false,
    artifact: fase.artifact,
    fields: null,
    inject: null,
    budget: fase.budget,
    units: null,
    unit: null,
    unitsFrom: null,
    consolidate: fase.consolidate,
    rationale: {},
    injectMethods: fase.inject_methods ?? null,
  };
  /* A pausa pela MESMA escrita da tela: `setPausa` acerta grau, `hitl` e a
     obrigatória juntos, e `nunca` deixa a fase como está (sem grau). */
  return setPausa(spec, fase.hitl);
}

/** Texto vazio é ausência: o banco guarda nulo, e a tela lê nulo como `''`. */
const ouNulo = (v: string | null | undefined) => (v && v.trim() !== '' ? v : null);

/**
 * A fase do rascunho no corpo do `PUT` — o caminho de volta de `faseDaFicha`.
 * Os ocupantes e o título do orquestrador entram porque "quem escreve" é
 * derivado deles (`quemEscreveDaFase`), e o `writer` gravado é o do painel.
 */
export function faseParaFicha(
  fase: StudioPhase,
  occupants: Record<string, ModuleFace[]>,
  orchestratorTitle: string,
): FaseV3 {
  const { spec } = fase;
  return {
    phase_id: fase.phaseId,
    name: ouNulo(spec.name),
    primitive: ouNulo(spec.primitive),
    participants: [...spec.participants],
    tasks: { ...spec.tasks },
    rounds: [...spec.rounds],
    slots: { ...spec.slots },
    artifact: spec.artifact,
    variant: spec.variant,
    gate: spec.gate,
    hitl: pausaDaFase(spec),
    ordinal: fase.ordinal,
    task: ouNulo(spec.task),
    // Inteiro: o input é `type=number` e aceita `2.5`, que o `ge=0` inteiro do
    // backend recusaria com um 422 que a pessoa não entenderia.
    budget: spec.budget == null ? null : Math.round(spec.budget),
    consolidate: spec.consolidate,
    writer: quemEscreveDaFase(spec, occupants, orchestratorTitle).slug,
    /* SEMPRE vai, inclusive nulo: o `PUT /squad/v1/squads/{slug}` recebe o squad
       inteiro (`SquadPhaseIn`) e chave omitida grava nulo — "todos". Sem ela, todo
       `Continuar` do Processo apagaria o corte autorado. O spec que chega aqui veio
       da ficha (`faseDaFicha`) ou é fase nova (`null`). */
    inject_methods: spec.injectMethods ?? null,
  };
}

const porOrdinal = <T extends { ordinal: number }>(a: T, b: T) => a.ordinal - b.ordinal;

export function fichaParaStudio(ficha: SquadFichaV3): { squad: StudioSquad; recipe: StudioRecipe } {
  const recipeSlug = receitaDoSquad(ficha.slug);
  const members = [...ficha.members].sort(porOrdinal).map((m) => ({
    role: m.role_id,
    agentSlug: m.agent_slug,
    dossierSlug: m.dossier_slug,
    model: null,
    sustain: null,
    ordinal: m.ordinal,
  }));
  const squad: StudioSquad = {
    slug: ficha.slug,
    name: ficha.name,
    recipeSlug,
    description: ficha.description ?? '',
    language: ficha.language || 'pt-BR',
    orchestratorTitle: ficha.orchestrator_title ?? '',
    lifecycle: ficha.status === 'published' ? 'published' : 'draft',
    origin: ficha.origin === 'panel' ? 'panel' : 'git',
    synthesizerAgent:
      members.find((m) => m.role === 'synthesizer')?.agentSlug ??
      ficha.synthesizer_fallback_agent_slug,
    qualityGate: {
      enabled: ficha.quality_gate_enabled,
      rubric: ficha.quality_gate_rubric,
      grounding: null,
      judgeModel: null,
      samples: null,
    },
    context: ficha.context ?? '',
    contextStrategic: ficha.context_strategic ?? '',
    /* Só quando o banco tem algum elo — a mesma forma da fixture para squad
       sem decisão (o plano lê `objectiveChain?.x ?? ""`). */
    ...(ficha.objective_goal || ficha.objective_decision || ficha.objective_truth
      ? {
          objectiveChain: {
            goal: ficha.objective_goal ?? '',
            decision: ficha.objective_decision ?? '',
            truth: ficha.objective_truth ?? '',
          },
        }
      : {}),
    posture: [...ficha.posture],
    rationale: {},
    members,
    /* O template é do SQUAD (29/10): gravado aqui, a aba Entregável e o bloco 4 o leem
       dele (`templateDoSquad`), e a receita segue como fallback de quem veio da fixture. */
    deliverableTemplate: ficha.readout_template,
    ...escolhaDoLayout(ficha.deliverable_layout),
    /* O que está no banco já passou pela validação do autor. */
    chatScript: (ficha.chat_script ?? []).map((l) => ({
      id: novoId(),
      momento: l.momento,
      fase: l.momento === 'gate' ? (l.fase ?? null) : null,
      mensagem: l.mensagem,
      esperado: l.esperado,
      validada: true,
    })),
  };
  const recipe: StudioRecipe = {
    slug: recipeSlug,
    name: ficha.recipe_origin || ficha.slug,
    origem: ficha.recipe_origin,
    backbone: ficha.backbone ?? '',
    readoutTemplate: ficha.readout_template,
    roles: [...ficha.roles].sort(porOrdinal).map((r) => ({
      roleId: r.role_id,
      archetype: r.archetype ?? '',
      hint: r.hint ?? '',
      minCount: r.min_count,
      maxCount: r.max_count,
      ordinal: r.ordinal,
    })),
    phases: [...ficha.phases]
      .sort(porOrdinal)
      .map((p) => ({ phaseId: p.phase_id, ordinal: p.ordinal, spec: faseDaFicha(p) })),
  };
  /* Sem agente, sem assento: o que o banco guardou vazio (antes da regra de
     26/10) não chega à loja. */
  return { squad, recipe: semAssentosVagos(squad, recipe) };
}
