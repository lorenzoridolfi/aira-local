import { useState, useCallback } from 'react';
import { toast } from 'sonner';
import type { Workspace, CreateWorkspaceInput, WorkspaceApiItem } from '../types';
import useFilteredFetch from '@/hooks/use-filtered-fetch';
import { workspaceApiService } from '../services/workspace-api-service';
import { workspaceService } from '../services/workspace-service';
import { useAuth } from '@/providers/AuthProvider';
import { useTenantScope } from '@/providers/TenantProvider';

const WORKSPACES_PATH = '/app/workspaces';
const LIMIT = 20;

function mapApiItem(item: WorkspaceApiItem): Workspace {
  return {
    id: item.id,
    name: item.name,
    challenge: item.name,
    icon: item.icon ?? 'Box',
    color: item.color ?? '#6366f1',
    custom_instructions: item.context ?? undefined,
    rag_status: 'empty',
    artifact_ids: [],
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

export function useWorkspaces({ enabled = true }: { enabled?: boolean } = {}) {
  const { accessToken } = useAuth();
  // Escopo do cliente selecionado. `deferred` é um gate que se SOMA ao `enabled`
  // do chamador: um `mjv-admin` sem cliente escolhido não tem espaços a listar, e
  // um GET sem `x-customer-id` cai no tenant de ORIGEM do token. `customerHeaders`
  // entra na chave estável do efeito do `useFilteredFetch` — é o que faz a troca
  // de cliente refazer a carga em vez de manter a lista do anterior na tela.
  // As MUTAÇÕES abaixo levam o mesmo header (MTFG-05): sem ele um espaço criado
  // com o cliente A na tela nasce no tenant de origem do token — escrita no
  // cliente errado, pior que leitura errada.
  const { deferred, customerHeaders } = useTenantScope();
  const [version, setVersion] = useState(0);

  const { data: workspaces, loading, error } = useFilteredFetch<Workspace, WorkspaceApiItem>(
    `${WORKSPACES_PATH}?page=1&limit=${LIMIT}&_v=${version}`,
    mapApiItem,
    {
      enabled: enabled && !deferred,
      headers: customerHeaders,
      onError: () =>
        toast.error('Não foi possível carregar os espaços', {
          description: 'Verifique sua conexão e tente novamente.',
        }),
    },
  );

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const create = useCallback(
    async (input: CreateWorkspaceInput) => {
      try {
        const ws = await workspaceApiService.createWorkspace(accessToken, input, customerHeaders);
        refresh();
        return ws;
      } catch {
        const ws = await workspaceService.createWorkspace(input);
        toast.error('Criado offline — sincronização pendente', {
          description: 'Não foi possível salvar no servidor.',
        });
        refresh();
        return ws;
      }
    },
    [accessToken, customerHeaders, refresh],
  );

  const update = useCallback(
    async (
      id: string,
      input: { name: string; icon: string; color: string; context: string | null },
    ) => {
      try {
        const ws = await workspaceApiService.updateWorkspace(
          accessToken,
          id,
          input,
          customerHeaders,
        );
        refresh();
        return ws;
      } catch (err) {
        toast.error('Não foi possível atualizar o espaço', {
          description: err instanceof Error ? err.message : undefined,
        });
        throw err;
      }
    },
    [accessToken, customerHeaders, refresh],
  );

  const updateAudience = useCallback(
    async (id: string, audience: { tenantIds: string[]; allClients: boolean }) => {
      try {
        await workspaceApiService.updateAudience(accessToken, id, audience, customerHeaders);
        refresh();
      } catch (err) {
        toast.error('Não foi possível atualizar a associação', {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [accessToken, customerHeaders, refresh]
  );

  const remove = useCallback(
    async (id: string) => {
      try {
        await workspaceApiService.deleteWorkspace(accessToken, id, customerHeaders);
        refresh();
        toast.success('Espaço excluído com sucesso');
      } catch (err) {
        toast.error('Não foi possível excluir o espaço', {
          description: err instanceof Error ? err.message : undefined,
        });
        throw err;
      }
    },
    [accessToken, customerHeaders, refresh],
  );

  return { workspaces, loading, error, refresh, create, update, updateAudience, remove };
}
