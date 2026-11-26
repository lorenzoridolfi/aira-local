// src/features/workspaces/types/index.ts

import type { PersonaProfile, EntrevistaResultado } from '@/features/users/types';

// from new-ux-ui/backend/schemas.py:Workspace @ commit 06c0dfc
//
// Frontend-side divergences (mock-era, intentional):
//  - rag_status: backend emits only "empty" | "has_sources".
//    "has_artifacts" exists here because the pre-backend mock service
//    still keys storage off artifact_ids.
//  - artifact_ids: no backend equivalent. Backend models knowledge as
//    WorkspaceSource[] (see schemas.py:WorkspaceSource). Will be
//    removed when source ingestion replaces the artifact mock layer.

// 'standard' = espaço normal. 'mjv-variant' e 'mjv-trend' são tipos MJV,
// criados pelo mjv-admin — em espaço interno (sem cliente) ou dentro de um
// cliente (modelo B: espaço sem cliente OU 1 cliente).
export type WorkspaceKind = 'standard' | 'mjv-variant' | 'mjv-trend';

export interface Workspace {
  id: string;
  name: string;
  // Associação a clientes (modelo C). Ausente/[] e allClients=false → espaço
  // INTERNO da MJV; allClients=true → compartilhado com TODOS os clientes;
  // senão, visível só aos tenants em tenantIds. Backend ainda precisa suportar.
  tenantIds?: string[];
  allClients?: boolean;
  kind?: WorkspaceKind;
  challenge?: string;
  description?: string;
  icon?: string;
  color: string;
  custom_instructions?: string;
  rag_status: 'empty' | 'has_artifacts' | 'has_sources';
  artifact_ids: string[];
  focus_quali_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateWorkspaceInput {
  name: string;
  kind?: WorkspaceKind;
  challenge?: string;
  description?: string;
  icon?: string;
  color?: string;
  custom_instructions?: string;
  artifact_ids?: string[];
  focus_quali_id?: string | null;
}

/* ── API Response (backend contract) ── */
export interface WorkspaceApiItem {
  id: string;
  tenantIds?: string[];
  allClients?: boolean;
  name: string;
  icon: string | null;
  color: string | null;
  context: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceListResponse {
  data: WorkspaceApiItem[];
  total: number;
  page: number;
  limit: number;
}

/* ── Artifact (frontend mock — kept for backward compat) ── */
export type ArtifactType = 'persona' | 'interview';

export interface Artifact {
  id: string;
  type: ArtifactType;
  name: string;
  summary: string;
  data: PersonaProfile | EntrevistaResultado;
}

/* ── Source (backend model) ── */
export type SourceKind = 'file' | 'quali' | 'radar' | 'note';

export interface SourceUsed {
  ref_id: string;
  kind: SourceKind;
  name: string;
  origin: 'focus' | 'source';
}

/* ── Response Mode ── */
export type ResponseMode = 'auto' | 'sources' | 'ignore';
export type ResolvedMode = 'sources' | 'ignore';

/* ── Chat ── */
export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** Backend: structured source references */
  sources_used: SourceUsed[] | string[];
  /** Modo efetivamente usado para gerar a resposta (apenas assistant) */
  resolved_mode?: ResolvedMode;
  /** Modo que o usuário havia solicitado no momento do envio (apenas assistant) */
  mode_preference?: ResponseMode;
  /** Estado de UI da mensagem (ex: "error" marca bolha a ser substituída no retry) */
  status?: 'error';
  /** Backend fields */
  workspace_id?: string;
  conversation_id?: string;
  attachments?: unknown[];
  created_at: string;
}

/* ── Config ── */
export interface OllamaConfig {
  url: string;
  model: string;
  customInstructions?: string;
}

export const DEFAULT_OLLAMA_CONFIG: OllamaConfig = {
  url: 'http://localhost:11434',
  model: 'llama3.2',
};
