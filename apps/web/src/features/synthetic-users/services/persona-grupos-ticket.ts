import { apiFetch } from '@/lib/api';

export interface GrupoStreamTicket {
  ticket: string;
  expires_in: number;
}

/**
 * Emite o ticket de curta duração do stream de grupos.
 *
 * `customerHeaders` vem do `useTenantScope` (`{ 'x-customer-id': id }` ou
 * `undefined`) e amarra o ticket — e portanto o EventSource aberto com ele — ao
 * cliente selecionado. Sem cliente o header fica AUSENTE de propósito: um
 * `x-customer-id: ""` faz o backend resolver o customer DEFAULT do usuário.
 */
export async function fetchGrupoStreamTicket(
  tabId: string,
  token: string,
  customerHeaders?: Record<string, string>
): Promise<GrupoStreamTicket> {
  return apiFetch<GrupoStreamTicket>('/personas/grupos/stream/ticket', {
    method: 'POST',
    token,
    headers: customerHeaders,
    body: JSON.stringify({ tab_id: tabId }),
  });
}
