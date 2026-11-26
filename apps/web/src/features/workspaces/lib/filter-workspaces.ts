import type { Workspace } from '../types';

interface WorkspaceContext {
  isMjvAdmin: boolean;
  currentTenantId: string | null;
}

/** Espaço interno = nenhum cliente associado e não compartilhado com todos. */
export function isInternalWorkspace(w: Workspace): boolean {
  return !w.allClients && (w.tenantIds?.length ?? 0) === 0;
}

/** Rótulo curto da associação do espaço, pra exibir no card. */
export function describeAudience(
  w: Pick<Workspace, 'tenantIds' | 'allClients'>,
): string {
  if (w.allClients) return 'Geral';
  const n = w.tenantIds?.length ?? 0;
  if (n === 0) return 'Interno';
  return n === 1 ? '1 cliente' : `${n} clientes`;
}

/**
 * Filtra espaços pelo contexto de navegação (modelo C).
 * - Não-admin: vê tudo (o escopo do tenant é resolvido na borda/API, não aqui).
 * - mjv-admin sem cliente selecionado: só os internos (sem clientes, não-todos).
 * - mjv-admin com cliente selecionado: os de "todos os clientes" + os daquele cliente.
 */
export function filterWorkspacesByContext(
  workspaces: Workspace[],
  { isMjvAdmin, currentTenantId }: WorkspaceContext,
): Workspace[] {
  if (!isMjvAdmin) return workspaces;
  if (currentTenantId === null) return workspaces.filter(isInternalWorkspace);
  return workspaces.filter(
    (w) => w.allClients || (w.tenantIds ?? []).includes(currentTenantId),
  );
}
