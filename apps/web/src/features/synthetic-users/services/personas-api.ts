import { apiFetch } from '@/lib/api';
import { baixarRelatorioLlm, type RelatorioLlm } from '@/lib/relatorio-llm';
import type { PersonaGroup } from '../types';
import type { PersonaProfile } from '@/features/users/types';

const BASE = '';

export interface GeradorPayload {
  quantidade: number;
  instrucoes: string;
  grupo?: string | null;
  grupo_id?: string | null;
  atributos?: { categorias: CategoriaAtributos[] } | Record<string, unknown> | null;
  contexto_produto?: string | null;
  /** Resumo da Fase 1 (resposta do gerar-atributos); omitido quando vazio. */
  nome_grupo?: string;
  resumo_grupo?: string;
  resumo_contexto_produto?: string;
}

export interface CriarGrupoPayload {
  label: string;
  tipo: 'b2b' | 'b2c';
  description?: string;
  tags?: string[];
  participantes?: number;
  attributes?: Array<{ id: string; label: string; value: string; type: string; category: string; source: string }>;
  briefing?: Record<string, unknown>;
}

/** Espelha `GrupoPersonaUpdatePayload` do api-personas. */
export interface AtualizarGrupoPayload {
  label?: string;
  description?: string;
  tags?: string[];
}

export interface AtributosPayload {
  quantidade: number;
  instrucoes: string;
  tipo_publico?: string | null;
  nome_grupo?: string | null;
  perfil_personas?: string | null;
  contexto_produto?: string | null;
}

export interface AtributoGerado {
  id: string;
  nome: string;
  tags: string[];
}

export interface CategoriaAtributos {
  id: string;
  nome: string;
  atributos: AtributoGerado[];
}

export interface AtributosResponse {
  tipo_publico: string;
  nome_grupo: string;
  resumo_grupo: string;
  resumo_contexto_produto: string;
  categorias: CategoriaAtributos[];
}

export interface PersonaSavePayload {
  nome: string;
  dados: Record<string, unknown>;
}

export interface BulkDeletePayload {
  ids: string[];
}

export interface BulkGrupoPayload {
  ids: string[];
  grupo?: string | null;
}

export interface BulkExportPayload {
  ids: string[];
}

export interface PreviewUpdatePayload {
  perfil: Record<string, unknown>;
}

export type { RelatorioLlm } from '@/lib/relatorio-llm';

export interface PreviewPersona {
  id: string;
  perfil: Record<string, unknown>;
}

/**
 * Chamadas do domínio personas.
 *
 * `headers` é o escopo de cliente do `useTenantScope()` (`{ 'x-customer-id': id }`
 * ou `undefined`). NÃO é opcional por conveniência: para papéis MJV o backend
 * resolve o tenant efetivo a partir desse header (`adapters/http/auth.py`,
 * `_resolve_tenant_id`) e, sem ele, cai no tenant de ORIGEM do usuário — não no
 * cliente selecionado. O efeito não é um erro visível: a leitura lista o cliente
 * certo (o stream de grupos e o `use-personas` já mandam o header) e a escrita
 * vai para outro balde — daí o 404 ao excluir um grupo que está na tela.
 *
 * Passe SEMPRE o `customerHeaders` do `useTenantScope()`, nunca
 * `{ 'x-customer-id': '' }`: string vazia faz o backend resolver o customer
 * DEFAULT em vez de nenhum.
 */
export const personasApi = {
  criarGrupo: (token: string | null, payload: CriarGrupoPayload, headers?: Record<string, string>): Promise<{ id: string }> =>
    apiFetch<{ id: string }>(`${BASE}/personas/grupos`, {
      token,
      headers,
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  /** `PATCH /personas/grupos/{id}`: só os campos enviados mudam; `tags: []` tira a tag. */
  atualizarGrupo: (
    token: string | null,
    grupoId: string,
    payload: AtualizarGrupoPayload,
    headers?: Record<string, string>,
  ): Promise<PersonaGroup> =>
    apiFetch<PersonaGroup>(`${BASE}/personas/grupos/${grupoId}`, {
      token,
      headers,
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteGrupo: (token: string | null, grupoId: string, headers?: Record<string, string>): Promise<void> =>
    apiFetch(`${BASE}/personas/grupos/${grupoId}`, { token, headers, method: 'DELETE' }),

  fetchGrupos: (token: string | null, headers?: Record<string, string>): Promise<PersonaGroup[]> =>
    apiFetch<PersonaGroup[]>(`${BASE}/personas/grupos`, { token, headers }),

  fetchPersonas: (token: string | null, headers?: Record<string, string>): Promise<PersonaProfile[]> =>
    apiFetch<PersonaProfile[]>(`${BASE}/personas`, { token, headers }),

  fetchPersonasByGroup: (token: string | null, grupoId: string, headers?: Record<string, string>): Promise<PersonaProfile[]> =>
    apiFetch<PersonaProfile[]>(`${BASE}/personas/grupos/${grupoId}/personas`, { token, headers }),

  fetchPersona: (token: string | null, id: string, headers?: Record<string, string>): Promise<PersonaProfile> =>
    apiFetch<PersonaProfile>(`${BASE}/personas/${id}`, { token, headers }),

  salvarPersona: (token: string | null, payload: PersonaSavePayload, headers?: Record<string, string>): Promise<unknown> =>
    apiFetch(`${BASE}/personas`, {
      token,
      headers,
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deletePersona: (token: string | null, id: string, headers?: Record<string, string>): Promise<void> =>
    apiFetch(`${BASE}/personas/${id}`, { token, headers, method: 'DELETE' }),

  deletePersonaBulk: (token: string | null, payload: BulkDeletePayload, headers?: Record<string, string>): Promise<{ status: string; deletadas: number }> =>
    apiFetch(`${BASE}/personas/bulk-delete`, {
      token,
      headers,
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePersonaGrupo: (token: string | null, id: string, grupo: string | null, headers?: Record<string, string>): Promise<{ status: string }> =>
    apiFetch(`${BASE}/personas/${id}/grupo`, {
      token,
      headers,
      method: 'PATCH',
      body: JSON.stringify({ grupo }),
    }),

  updateGrupoBulk: (token: string | null, payload: BulkGrupoPayload, headers?: Record<string, string>): Promise<{ status: string; atualizadas: number }> =>
    apiFetch(`${BASE}/personas/bulk-grupo`, {
      token,
      headers,
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportPersonasBulk: (token: string | null, payload: BulkExportPayload, headers?: Record<string, string>): Promise<Blob> =>
    fetch(`${getApiBase()}${BASE}/personas/bulk-export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: JSON.stringify(payload),
    }).then((res) => {
      if (!res.ok) throw new Error(`Export failed: ${res.status}`);
      return res.blob();
    }),

  /**
   * Relatório de uso da LLM da geração do grupo (`GET /personas/grupos/{id}/llm-report`,
   * spec `api-personas-relatorio-uso-llm`, PRL-16/23), só para `mjv-admin` — a tela esconde
   * o item dos outros papéis e o backend devolve 403 de qualquer jeito.
   *
   * Download, refresh no 401 e 404 com o `detail`: ver `baixarRelatorioLlm`. Nome do arquivo:
   * `relatorio-llm-<AAAA-MM-DD>-<id curto>.md`.
   */
  exportarRelatorioLlm: (
    token: string | null,
    grupoId: string,
    headers?: Record<string, string>,
  ): Promise<RelatorioLlm> =>
    baixarRelatorioLlm(
      `${BASE}/personas/grupos/${grupoId}/llm-report`,
      'relatorio-llm',
      grupoId,
      token,
      headers,
    ),

  fetchPreview: (token: string | null, headers?: Record<string, string>): Promise<PreviewPersona[]> =>
    apiFetch<PreviewPersona[]>(`${BASE}/personas/preview`, { token, headers }),

  updatePreview: (token: string | null, previewId: string, payload: PreviewUpdatePayload, headers?: Record<string, string>): Promise<unknown> =>
    apiFetch(`${BASE}/personas/preview/${previewId}`, {
      token,
      headers,
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deletePreview: (token: string | null, previewId: string, headers?: Record<string, string>): Promise<void> =>
    apiFetch(`${BASE}/personas/preview/${previewId}`, { token, headers, method: 'DELETE' }),

  clearPreview: (token: string | null, headers?: Record<string, string>): Promise<void> =>
    apiFetch(`${BASE}/personas/preview`, { token, headers, method: 'DELETE' }),

  gerarAtributos: (token: string | null, payload: AtributosPayload, headers?: Record<string, string>): Promise<AtributosResponse> =>
    apiFetch<AtributosResponse>(`${BASE}/personas/gerar-atributos`, {
      token,
      headers,
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  gerarPreview: (token: string | null, payload: GeradorPayload, headers?: Record<string, string>): Promise<{ perfis: unknown[]; total: number }> =>
    apiFetch(`${BASE}/personas/gerar-preview`, {
      token,
      headers,
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

function getApiBase(): string {
  return (import.meta as any).env?.VITE_API_URL ?? 'http://localhost:3000';
}
