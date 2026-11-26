/**
 * O arquivo de squads no banco: arquivar, restaurar, excluir de vez e a lista dos arquivados.
 *
 * Porte do `a65fdb4` da flint-squads sobre o namespace que o Studio já usa (`/squad/v1`,
 * o CRUD de compatibilidade da v4). Transporte puro, no molde de `agents-api.ts`: tudo por
 * `apiFetch`, que resolve base URL, token, CSRF e o refazer no 401. Quem junta rota e loja
 * é `use-arquivo-de-squads.ts`.
 *
 * As regras são do servidor: arquivar é soft delete e reserva o slug; excluir de vez só
 * vale para o arquivado (senão 409) e leva todas as versões; um squad com execuções não se
 * exclui (409 `purge_blocked`). Sem `customerHeaders`: o acervo é compartilhado.
 */

import { ApiError, apiFetch } from "@/lib/api";

const ACERVO = "/squad/v1/squads";
export const SQUADS_ARQUIVADOS_PATH = `${ACERVO}/archived`;

/** Item de `GET /squad/v1/squads/archived` (o `ResumoArquivado` da v3). */
export interface SquadArquivadoV3 {
  slug: string;
  name: string;
  description: string | null;
  version: number;
  /** Da versão vigente: `draft` | `published`. */
  status: string;
  updated_at: string;
  archived_at: string;
  archived_by: string | null;
}

function caminhoDo(slug: string): string {
  return `${ACERVO}/${encodeURIComponent(slug)}`;
}

export async function listarArquivados(
  token: string | null = null,
): Promise<SquadArquivadoV3[]> {
  return (await apiFetch<SquadArquivadoV3[]>(SQUADS_ARQUIVADOS_PATH, { token })) ?? [];
}

export function arquivarSquad(slug: string, token: string | null = null): Promise<void> {
  return apiFetch<void>(caminhoDo(slug), { method: "DELETE", token });
}

export function restaurarSquad(slug: string, token: string | null = null): Promise<unknown> {
  return apiFetch<unknown>(`${caminhoDo(slug)}/restore`, { method: "POST", token });
}

export function excluirSquad(slug: string, token: string | null = null): Promise<void> {
  return apiFetch<void>(`${caminhoDo(slug)}/purge`, { method: "DELETE", token });
}

/** 404 do arquivar. O servidor responde assim tanto ao squad que não conhece (vive só na
    loja desta sessão) quanto ao que já está arquivado; quem chama separa os dois pela
    lista dos arquivados. */
export function foraDoBanco(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

export type GestoDoArquivo = "arquivar" | "restaurar" | "excluir";

const FALHA: Record<GestoDoArquivo, string> = {
  arquivar: "Não foi possível arquivar o squad. Tente novamente.",
  restaurar: "Não foi possível restaurar o squad. Tente novamente.",
  excluir: "Não foi possível excluir o squad. Tente novamente.",
};

/** O `detail` do corpo do erro, quando houver (o `ApiError` guarda o corpo na mensagem). */
function detalheDo(e: ApiError): string {
  try {
    const corpo: unknown = JSON.parse(e.message);
    const detalhe = (corpo as { detail?: unknown } | null)?.detail;
    return typeof detalhe === "string" ? detalhe : "";
  } catch {
    return "";
  }
}

/** Falha do arquivo → frase para a tela. No excluir, o 409 é o squad que voltou ao acervo
    por outra aba antes do clique, ou o que tem sessões no histórico. */
export function erroDoArquivo(e: unknown, gesto: GestoDoArquivo): string {
  if (e instanceof ApiError) {
    if (e.status === 409 && gesto === "excluir") {
      if (detalheDo(e).includes("runs")) {
        return "Este squad tem sessões no histórico e não pode ser excluído. Ele segue arquivado.";
      }
      return "Este squad não está mais arquivado. Recarregue a lista.";
    }
    if (e.status === 401 || e.status === 403) {
      return "Você não tem permissão para mexer no acervo de squads.";
    }
    if (e.status >= 500) return "O serviço de squads está indisponível no momento.";
  }
  return FALHA[gesto];
}
