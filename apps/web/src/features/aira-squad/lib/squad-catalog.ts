/**
 * Cliente de LEITURA do catálogo aira-squad (Experts, Squads e satélites).
 *
 * Substitui os mocks do front (`@/mocks` → aira-squad-mock-data.ts) por dados reais
 * servidos pelo backend (api-ai-squad) sob `/squad/catalog/*` e `/squad/capabilities/*`.
 * Mesmo transporte das sessões (`squad-engine.ts`): passa pela `apiFetch` (lib/api.ts),
 * que anexa `Authorization: Bearer <token>` e faz o retry de refresh no 401. O `token`
 * vem do `useAuth()` no provider/componentes chamadores.
 */

import { apiFetch } from "@/lib/api";

import type { Expert, ExpertSquad } from "../types";

/** Squad do catálogo do backend: o `ExpertSquad` do front + o `engineSlug` (mapa
    hub→receita do motor), que antes vivia hardcoded em `engine-squads.ts`. */
export type CatalogSquad = ExpertSquad & { engineSlug?: string };

/** Templates de narração da triagem (antes em `MOCK_TRIAGE_*`). */
export interface TriageScript {
  analysis: string[];
  match: string[];
  finalize: string[];
  checkpoint: string;
}

/** Todos os experts do catálogo (com skills). */
export function listExperts(token: string | null = null): Promise<Expert[]> {
  return apiFetch<Expert[]>("/squad/v1/catalog/agents", { token });
}

/** Agentes da biblioteca (spec `library-perfis-do-crew-data`): os agentes do CORPUS
    (`crew_data/library/agents`), não os do seed de `listExperts`. Alimenta só a aba
    Agentes — Times/Canvas/Triagem continuam em `listExperts`. */
export function listProfiles(token: string | null = null): Promise<Expert[]> {
  return apiFetch<Expert[]>("/squad/v1/catalog/profiles", { token });
}

/** Um expert por id. Lança em 404. */
export function getExpert(id: string, token: string | null = null): Promise<Expert> {
  return apiFetch<Expert>(`/squad/catalog/experts/${encodeURIComponent(id)}`, { token });
}

/** Squads publicados do catálogo (a API só devolve os publicados). */
export function listSquads(token: string | null = null): Promise<CatalogSquad[]> {
  return apiFetch<CatalogSquad[]>("/squad/v1/catalog/squads", { token });
}

/** Um squad por id. Lança em 404. */
export function getSquad(id: string, token: string | null = null): Promise<CatalogSquad> {
  return apiFetch<CatalogSquad>(`/squad/catalog/squads/${encodeURIComponent(id)}`, { token });
}

/** Squad da BIBLIOTECA (spec `library-squads-do-corpus`): o manifesto do corpus — o
    time que o motor executa —, com a receita e o `engineSlug` sempre presentes. */
export interface LibrarySquad extends ExpertSquad {
  engineSlug: string;
  /** Receita do motor que este time roda (ex.: `ideation-workshop-v3`). */
  recipe: string;
}

/** Resposta de `/squad/catalog/library-squads`.

    Os orquestradores vêm em lista PRÓPRIA porque são leads SINTÉTICOS: o manifesto
    declara só o título (`orchestrator.title`), nunca um agente — então eles não existem
    no corpus e não podem entrar em `/catalog/profiles` sem poluir a aba Agentes. Quem os
    junta à pool de experts é a tela. */
export interface LibrarySquadsResponse {
  squads: LibrarySquad[];
  orchestrators: Expert[];
}

/** Squads da biblioteca (spec `library-squads-do-corpus`): os manifestos do CORPUS, não
    os 20 do seed de `listSquads`. Alimenta só a aba Squads — Canvas, Triagem e
    Atividades continuam em `listSquads`. */
export function listLibrarySquads(
  token: string | null = null,
): Promise<LibrarySquadsResponse> {
  return apiFetch<LibrarySquadsResponse>("/squad/catalog/library-squads", { token });
}

/** Templates de narração da triagem. */
export function getTriageScript(token: string | null = null): Promise<TriageScript> {
  return apiFetch<TriageScript>("/squad/v1/session/triage", { token });
}

/** Capability de editar squad do usuário autenticado (false até ligar no JWT). */
export async function getSquadEditCapability(token: string | null = null): Promise<boolean> {
  const body = await apiFetch<{ granted: boolean }>("/squad/capabilities/squad-editing", { token });
  return !!body?.granted;
}
