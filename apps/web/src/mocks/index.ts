/**
 * ┌─────────────────────────────────────────────────┐
 * │  MOCK DATA — safe to delete when real API ready │
 * │  Branch: mocks                                  │
 * │  Remove this entire directory: src/mocks/       │
 * │  Then grep for "// @mock" to fix consumers.     │
 * └─────────────────────────────────────────────────┘
 */

// Quali (pesquisas qualitativas)
export { MOCK_RESEARCHES } from "./quali-mock-data";
export {
  MOCK_OUVINTES_BLOCKS,
  MOCK_OUVINTES_OBJETIVO,
  type QuestionnaireBlock,
} from "./ouvintes-questionnaire-mock-data";

// Personas (jornada /attributes → /personas)
export { MOCK_PERSONA_GROUPS } from "./persona-groups-mock-data";
export { MOCK_USERS } from "./users-mock-data";
export { MOCK_PERSONAS_NAO_OUVINTES_MUNDO_LIVRE } from "./personas-nao-ouvintes-mock-data";
export { MOCK_PERSONAS_NAO_OUVEM_RADIO } from "./personas-nao-ouvem-radio-mock-data";
export { MOCK_PERSONAS_OUVINTES_MUNDO_LIVRE } from "./personas-ouvintes-mundo-livre-mock-data";
export { MOCK_PERSONAS_MECANICOS_VIBRA } from "./personas-mecanicos-vibra-mock-data";
export { MOCK_PERSONAS_DONOS_VEICULOS_VIBRA } from "./personas-donos-veiculos-vibra-mock-data";

// Briefing/atributos pré-preenchidos (simula jornada concluída)
export { MOCK_REVIEW_STATE } from "./review-state-mock-data";

// Entrevistas
export { MOCK_RESULTADOS } from "./entrevista-mock-data";
export { MOCK_RESULTADOS_MUNDO_LIVRE } from "./entrevista-mundo-livre-mock-data";
export { MOCK_RESULTADOS_DONOS_VEICULOS_VIBRA } from "./entrevista-donos-veiculos-vibra-mock-data";
export { MOCK_RESULTADOS_MECANICOS_VIBRA } from "./entrevista-mecanicos-vibra-mock-data";

// Questionários de pesquisa (blocos + objetivo) — Vibra / Lubrax+ Auto Resolve
export {
  MOCK_DONOS_VEICULOS_VIBRA_BLOCKS,
  MOCK_DONOS_VEICULOS_VIBRA_OBJETIVO,
} from "./donos-veiculos-vibra-questionnaire-mock-data";
export {
  MOCK_MECANICOS_VIBRA_BLOCKS,
  MOCK_MECANICOS_VIBRA_OBJETIVO,
} from "./mecanicos-vibra-questionnaire-mock-data";
export { seedGroupQuestionnaire } from "./seed-group-questionnaire";

// Settings
export { MOCK_MEMBERS, MOCK_USAGE, MOCK_EXECUTIONS } from "./settings-mock-data";

// Review
export { MOCK_ATTRIBUTES, MOCK_B2B_ATTRIBUTES } from "./review-mock-data";

// Home
export { MOCK_WORKSPACES, MOCK_MJV_SPACES } from "./home-mock-data";

// Flint Squad (orquestração de especialistas)
export {
  MOCK_EXPERTS,
  MOCK_EXPERTS_ALL,
  MOCK_SQUADS,
  MOCK_PREVIEW_SQUADS,
  MOCK_DELIVERIES,
  MOCK_TRIAGE_ANALYSIS_STEPS,
  MOCK_TRIAGE_MATCH_STEPS,
  MOCK_TRIAGE_FINALIZE_STEPS,
  MOCK_TRIAGE_CHECKPOINT,
  MOCK_SUGGESTION,
} from "./aira-squad-mock-data";
export { MOCK_SQUAD_DELIVERABLES } from "./squad-deliverables-mock-data";

// Tenants (multi-tenant — admin MJV)
export { MOCK_TENANTS, MJV_INTERNAL_TENANT } from "./tenants-mock-data";

// Permissions (§3.4 — hooks de gates + panels do MembersList accordion)
export {
  MOCK_MJV_TEAM,
  MOCK_WORKSPACE_MEMBERS,
  MOCK_FEATURE_REVOKES,
  MOCK_MEMBER_STATS,
  MOCK_AUDIT_LOG,
  type MjvTeamMember,
  type WorkspaceMember,
  type FeatureRevoke,
  type MemberStats,
  type PermissionChangeKind,
  type PermissionAuditEvent,
} from "./permissions-mock-data";
