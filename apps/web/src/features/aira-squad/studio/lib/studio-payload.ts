/**
 * `StudioSquad` + `StudioRecipe` → o corpo do `PUT /squad/studio/squads/{slug}`.
 *
 * Função PURA, em módulo próprio, por duas razões práticas:
 *
 * 1. é a peça mais fácil de errar da integração e a mais barata de testar sem rede;
 * 2. **o backend recusa chave desconhecida** (`extra="forbid"`). Metade do trabalho aqui
 *    é decidir o que NÃO sai.
 *
 * ## O que não sai, e por quê
 *
 * O `studio-types.ts` marca uma dúzia de campos como "rascunho local": eles existem na
 * loja, não saem no YAML, o motor não os lê e **não têm coluna** no `ai_crew`.
 * Emiti-los transformaria todo save num 422 — `orchestratorType`, `orchestratorModel`,
 * `orchestratorLevel`, `orchestratorRights`, `briefing`, `briefingAttachments`,
 * `rationale`, `deliverableModules`, `deliverableTabs`, `deliverableTemplate`,
 * `validationState`, `scope`, `owner`, `originSlug`, `originRevision`, `audience`,
 * `lifecycle` e `origin`.
 *
 * Três deles merecem nota, porque a ausência não é descuido:
 *
 * - `lifecycle` e `origin` são do SERVIDOR. O squad do painel nasce `draft`/`panel`, e
 *   mandá-los seria o cliente escolher o próprio estado.
 * - `audience` é estado do banco e viaja por rota própria (`lib/use-squad-audience.ts`),
 *   deliberadamente fora da loja.
 * - `deliverableModules`/`deliverableTabs` são a única perda REAL de conteúdo autorado
 *   nesta onda: o entregável ainda não tem tabela. Ficam na loja, como estavam.
 *
 * ## O que sai e não é óbvio
 *
 * A `objectiveChain` vira três colunas planas. `objective_decision` é a resposta da
 * primeira pergunta do fluxo ("qual decisão esta squad ajuda a tomar?") — o campo pelo
 * qual esta feature inteira existe.
 *
 * `inject_methods` (MET-16) só sai quando o spec da fase TEM a chave. O painel mescla:
 * chave omitida mantém o valor do servidor, `null` explícito volta para "todos". A
 * receita que chega aqui nem sempre veio da ficha — a proposta do `Sugerir squad`
 * monta as fases sem a chave (`aplicarProposta`) —, e mandar `null` nesse
 * caminho apagaria um corte que o autor gravou. Spec lido da ficha sempre tem a chave
 * (`faseDaFicha`), e então o valor vai como está, inclusive `null`.
 *
 * `qualityGate.enabled` é TRI-ESTADO na loja (`null` = não declarado) e booleano na
 * coluna. `null` vira `false`: "não declarado" e "declarado desligado" convergem no
 * banco, e é uma perda conhecida — a coluna não distingue os dois.
 */

import type { StudioRecipe, StudioSquad } from "./studio-types";

/** Um papel, na forma do `RecipeRoleDoc` do corpus. */
export interface PapelDoPayload {
  role_id: string;
  archetype: string;
  hint: string;
  min_count: number | null;
  max_count: number | null;
  ordinal: number;
}

/** Uma fase, com as chaves que `crew_recipe_phases`/`squad_phase` têm. */
export interface FaseDoPayload {
  phase_id: string;
  name: string;
  primitive: string;
  participants: string[];
  tasks: Record<string, string>;
  rounds: string[];
  slots: Record<string, string>;
  artifact: string | null;
  variant: string | null;
  gate: string | null;
  hitl: boolean;
  /** Validação obrigatória (`pausa_obrigatoria`): a fase para mesmo com a sessão em Auto;
      o v4 grava `hitl = sempre`. */
  gate_required: boolean;
  ordinal: number;
  /** `PanelPhaseIn.inject_methods` (MET-16). Ausente = o servidor mantém o valor
      corrente; `null` explícito = volta para "todos". */
  inject_methods?: number | null;
}

/** Um assento: papel → agente (+ dossiê). */
export interface MembroDoPayload {
  role: string;
  agent: string;
  dossier: string | null;
  ordinal: number;
}

/** O corpo do PUT. Espelha `SquadDoPainel` de `routes/studio.py`. */
export interface SquadPayload {
  name: string;
  recipe_slug: string;
  description: string;
  language: string;
  orchestrator_title: string;
  synthesizer_agent: string | null;
  quality_gate_enabled: boolean;
  quality_gate_rubric: string | null;
  context: string;
  posture: string[];
  backbone: string;
  recipe_origin: string | null;
  objective_goal: string | null;
  objective_decision: string | null;
  objective_truth: string | null;
  context_strategic: string | null;
  roles: PapelDoPayload[];
  phases: FaseDoPayload[];
  members: MembroDoPayload[];
}

/** Texto vazio vira `null`: a coluna é anulável e "" não é um valor de objetivo. */
function ouNulo(texto: string | undefined): string | null {
  const limpo = (texto ?? "").trim();
  return limpo === "" ? null : limpo;
}

export function montarPayload(squad: StudioSquad, recipe: StudioRecipe): SquadPayload {
  /* `apps/web` não tem `strictNullChecks` (ver references/ambiente.md): um campo ausente
     compila como se estivesse lá. Todo acesso opcional abaixo é defendido à mão — é o
     que impede um `undefined` de virar `null` no banco sem ninguém notar. */
  const elo = squad.objectiveChain;

  return {
    name: (squad.name ?? "").trim(),
    /* O slug ESTÁVEL da receita, nunca um id de snapshot. No `ai_crew` a receita é
       absorvida pelo squad e este campo vira rastreio (`recipe_origin`), mas continua
       sendo por ele que se acha duas cópias que divergiram. */
    recipe_slug: squad.recipeSlug,
    description: squad.description ?? "",
    language: squad.language || "pt-BR",
    orchestrator_title: squad.orchestratorTitle || "Facilitador",
    synthesizer_agent: squad.synthesizerAgent ?? null,
    /* Tri-estado → booleano: `null` ("não declarada") e `false` ("declarada desligada")
       convergem. A coluna não distingue os dois, e inventar um terceiro valor aqui só
       mentiria sobre o que foi gravado. */
    quality_gate_enabled: squad.qualityGate?.enabled === true,
    quality_gate_rubric: squad.qualityGate?.rubric ?? null,
    context: squad.context ?? "",
    posture: squad.posture ?? [],
    backbone: recipe.backbone ?? "",
    /* De onde a cópia própria veio: o processo do acervo que o squad escolheu, e não
       o slug da cópia, que só diz de quem ela é. */
    recipe_origin: recipe.origem ?? recipe.slug ?? null,
    objective_goal: ouNulo(elo?.goal),
    objective_decision: ouNulo(elo?.decision),
    objective_truth: ouNulo(elo?.truth),
    context_strategic: ouNulo(squad.contextStrategic),
    roles: (recipe.roles ?? []).map((papel) => ({
      role_id: papel.roleId,
      archetype: papel.archetype ?? "",
      hint: papel.hint ?? "",
      min_count: papel.minCount ?? null,
      max_count: papel.maxCount ?? null,
      ordinal: papel.ordinal,
    })),
    phases: (recipe.phases ?? []).map((fase) => ({
      phase_id: fase.phaseId,
      name: fase.spec?.name ?? "",
      primitive: fase.spec?.primitive ?? "",
      participants: fase.spec?.participants ?? [],
      tasks: fase.spec?.tasks ?? {},
      rounds: fase.spec?.rounds ?? [],
      slots: fase.spec?.slots ?? {},
      artifact: fase.spec?.artifact ?? null,
      variant: fase.spec?.variant ?? null,
      gate: fase.spec?.gate ?? null,
      hitl: fase.spec?.hitl === true,
      gate_required: fase.spec?.gateRequired === true,
      ordinal: fase.ordinal,
      ...(fase.spec?.injectMethods === undefined
        ? {}
        : { inject_methods: fase.spec.injectMethods }),
    })),
    members: (squad.members ?? []).map((membro) => ({
      role: membro.role,
      agent: membro.agentSlug,
      dossier: membro.dossierSlug ?? null,
      ordinal: membro.ordinal,
    })),
  };
}
