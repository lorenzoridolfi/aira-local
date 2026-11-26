// src/features/workspaces/services/workspace-service.ts
//
// Service localStorage para operações CRUD individuais (usado por use-workspace, artifact-service).
// A listagem na Home usa workspace-api-service.ts (API real).

import type { Workspace, CreateWorkspaceInput, Artifact } from '../types';
import { artifactService } from './artifact-service';
import { generateId } from '@/lib/id';

const STORAGE_KEY = 'aira_workspaces';

function loadWorkspaces(): Map<string, Workspace> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Map();
    const arr: Workspace[] = JSON.parse(raw);
    return new Map(arr.map((w) => [w.id, w]));
  } catch {
    return new Map();
  }
}

function saveWorkspaces(map: Map<string, Workspace>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...map.values()]));
}

export const workspaceService = {
  getWorkspace: async (id: string): Promise<Workspace> => {
    const map = loadWorkspaces();
    const ws = map.get(id);
    if (!ws) throw new Error(`Workspace ${id} não encontrado`);
    return ws;
  },

  createWorkspace: async (input: CreateWorkspaceInput): Promise<Workspace> => {
    const map = loadWorkspaces();
    const now = new Date().toISOString();
    const ws: Workspace = {
      id: generateId(),
      name: input.name,
      challenge: input.challenge,
      description: input.description,
      icon: input.icon,
      color: input.color ?? '#6366f1',
      custom_instructions: input.custom_instructions,
      rag_status: (input.artifact_ids?.length ?? 0) > 0 ? 'has_artifacts' : 'empty',
      artifact_ids: input.artifact_ids ?? [],
      created_at: now,
      updated_at: now,
    };
    map.set(ws.id, ws);
    saveWorkspaces(map);
    return ws;
  },

  updateWorkspace: async (id: string, input: Partial<CreateWorkspaceInput>): Promise<Workspace> => {
    const map = loadWorkspaces();
    const ws = map.get(id);
    if (!ws) throw new Error(`Workspace ${id} não encontrado`);

    if (input.name !== undefined) ws.name = input.name;
    if (input.challenge !== undefined) ws.challenge = input.challenge;
    if (input.description !== undefined) ws.description = input.description;
    if (input.icon !== undefined) ws.icon = input.icon;
    if (input.color !== undefined) ws.color = input.color ?? ws.color;
    if (input.custom_instructions !== undefined) ws.custom_instructions = input.custom_instructions;
    if (input.artifact_ids !== undefined) {
      ws.artifact_ids = input.artifact_ids;
      ws.rag_status = input.artifact_ids.length > 0 ? 'has_artifacts' : 'empty';
    }
    if (input.focus_quali_id !== undefined) ws.focus_quali_id = input.focus_quali_id;
    ws.updated_at = new Date().toISOString();

    map.set(id, ws);
    saveWorkspaces(map);
    return ws;
  },

  deleteWorkspace: async (id: string): Promise<void> => {
    const map = loadWorkspaces();
    map.delete(id);
    saveWorkspaces(map);
  },

  getWorkspaceWithArtifacts: async (
    id: string
  ): Promise<{ workspace: Workspace; artifacts: Artifact[] }> => {
    const ws = await workspaceService.getWorkspace(id);
    const allArtifacts = artifactService.getAvailableArtifacts();
    const artifacts = allArtifacts.filter((a) => ws.artifact_ids.includes(a.id));
    return { workspace: ws, artifacts };
  },
};
