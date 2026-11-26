/**
 * A ficha REAL de `synthetic-focus-group` no RDS dev (25/09/2026), lida por
 * `ai_crew.leitura.ficha("squad", …)` — o squad que abria em NotFound. Só os
 * campos da resposta da rota (`SquadFicha`); os ids internos ficam de fora.
 */
import type { SquadFichaV3 } from './squad-ficha-v3';

export const FICHA_SYNTHETIC_FOCUS_GROUP: SquadFichaV3 = {
  slug: 'synthetic-focus-group',
  name: 'synthetic-focus-group',
  description: '',
  language: 'pt-BR',
  orchestrator_title: 'Facilitador',
  context: '',
  posture: [],
  backbone: 'Grupo focal sintético: posições nominais + negociação em rodadas + mapa de acordo',
  recipe_origin: 'synthetic-focus-group',
  quality_gate_enabled: false,
  objective_goal: null,
  objective_decision: null,
  objective_truth: null,
  context_strategic: null,
  version: 1,
  status: 'draft',
  updated_at: '2026-09-01T17:55:13.519670Z',
  published_at: null,
  roles: [
    {
      role_id: 'stakeholder',
      archetype: 'stakeholder',
      hint: 'Atores de um ecossistema de decisão real, cada um com dossiê próprio (kind: dossier) e pontos cegos autênticos do papel',
      min_count: 4,
      max_count: 6,
      ordinal: 0,
    },
  ],
  phases: [
    { phase_id: '0', name: 'Setup & Enquadramento do Tema', primitive: 'frame-challenge', participants: [], tasks: {}, rounds: [], slots: {}, artifact: '00-briefing', variant: null, gate: 'framing', hitl: 'manual', ordinal: 0, task: null, budget: null, consolidate: null, writer: null },
    {
      phase_id: '1', name: 'Posições de Abertura', primitive: 'parallel-inquiry', participants: ['stakeholder'],
      tasks: { stakeholder: 'Posição de abertura sobre o tema, 100% pela lógica do seu papel: interesse central, o que defende, o que teme, condições mínimas. Ancorada no seu dossiê.' },
      rounds: [], slots: {}, artifact: '01-opening-positions', variant: 'nominal', gate: null, hitl: 'nunca', ordinal: 1, task: null, budget: null, consolidate: null, writer: null,
    },
    { phase_id: '2', name: 'Debate & Negociação', primitive: 'round-robin', participants: ['stakeholder'], tasks: {}, rounds: ['reacao-cruzada', 'disrupcao', 'concessoes'], slots: {}, artifact: '02-debate-rounds', variant: null, gate: null, hitl: 'nunca', ordinal: 2, task: null, budget: null, consolidate: null, writer: null },
    { phase_id: '3', name: 'Mapa de Acordo', primitive: 'converge-cluster', participants: [], tasks: {}, rounds: [], slots: {}, artifact: '03-convergence-map', variant: 'mapa-de-acordo', gate: null, hitl: 'nunca', ordinal: 3, task: null, budget: null, consolidate: null, writer: null },
    { phase_id: '4', name: 'Síntese & Readout para o Cliente', primitive: 'synthesis', participants: [], tasks: {}, rounds: [], slots: {}, artifact: 'readout', variant: null, gate: null, hitl: 'nunca', ordinal: 4, task: null, budget: null, consolidate: null, writer: null },
  ],
  members: [],
  quality_gate_rubric: null,
  readout_template: 'library/visual-artifacts/readout-synthetic-focus-group.html',
  synthesizer_fallback_agent_slug: null,
};
