import { ApiError } from '@/lib/api';

/**
 * Mensagem do teto de Capacidade do tenant, quando o erro é ele.
 *
 * O `api-personas-sinteticas-quali` recusa criar grupo ou gerar personas acima
 * do teto com 422 e `{"detail": {"code": "limite_capacidade", "message": …}}`.
 * O `apiFetch` guarda o corpo cru em `ApiError.message`; aqui ele é lido e a
 * mensagem (já em PT-BR, pronta para o usuário) é devolvida. Qualquer outro
 * erro devolve `null` — quem chama segue com a copy genérica dele.
 */
export function lerLimiteCapacidade(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  try {
    const body = JSON.parse(err.message) as { detail?: { code?: unknown; message?: unknown } };
    const detail = body?.detail;
    if (detail?.code !== 'limite_capacidade') return null;
    return typeof detail.message === 'string' && detail.message ? detail.message : null;
  } catch {
    return null;
  }
}
