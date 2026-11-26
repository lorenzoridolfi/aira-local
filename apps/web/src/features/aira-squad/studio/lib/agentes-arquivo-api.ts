/**
 * O arquivo de agentes no banco: a lista dos arquivados e a exclusão de vez.
 *
 * O par de `squads-arquivo-api.ts` (porte do `a65fdb4` da flint-squads), sobre
 * `/squad/v1/agents`. Arquivar e restaurar já moram em `agents-api.ts` (com o parser do
 * 409 `referenciado_por`) e são reusados daqui, sem uma segunda cópia do transporte.
 *
 * Duas regras do servidor importam:
 *
 * - Arquivar responde 409 (`referenciado_por`) quando a versão vigente de um squad ativo
 *   escala o agente.
 * - Excluir de vez (`DELETE /{slug}/purge`) só vale para o arquivado, e responde 409
 *   `purge_blocked` (com `referenciado_por`) enquanto alguma versão de squad, mesmo de um
 *   squad arquivado, escalar o agente: o elenco aponta para ele com `RESTRICT`.
 */

import { ApiError, apiFetch } from "@/lib/api";

import { bloqueadoresDe } from "./agents-api";

const ACERVO = "/squad/v1/agents";
export const AGENTES_ARQUIVADOS_PATH = `${ACERVO}/archived`;

/** Item de `GET /squad/v1/agents/archived` (o `ResumoArquivado` da v3). */
export interface AgenteArquivadoV3 {
  slug: string;
  name: string;
  description: string | null;
  archived_at: string;
  archived_by: string | null;
}

export async function listarAgentesArquivados(
  token: string | null = null,
): Promise<AgenteArquivadoV3[]> {
  return (await apiFetch<AgenteArquivadoV3[]>(AGENTES_ARQUIVADOS_PATH, { token })) ?? [];
}

export function excluirAgente(slug: string, token: string | null = null): Promise<void> {
  return apiFetch<void>(`${ACERVO}/${encodeURIComponent(slug)}/purge`, {
    method: "DELETE",
    token,
  });
}

/** 404 do arquivar: o agente que o banco não conhece ou o que já está arquivado; quem
    chama separa os dois pela lista dos arquivados. */
export function agenteForaDoBanco(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

export type GestoDoArquivoDeAgente = "arquivar" | "restaurar" | "excluir";

const FALHA: Record<GestoDoArquivoDeAgente, string> = {
  arquivar: "Não foi possível arquivar o agente. Tente novamente.",
  restaurar: "Não foi possível restaurar o agente. Tente novamente.",
  excluir: "Não foi possível excluir o agente. Tente novamente.",
};

/** Falha do arquivo → frase para a tela. */
export function erroDoArquivoDeAgente(e: unknown, gesto: GestoDoArquivoDeAgente): string {
  if (e instanceof ApiError) {
    if (e.status === 409) {
      const quem = bloqueadoresDe(e).map((b) => b.name);
      if (gesto === "excluir") {
        return quem.length
          ? `O agente segue no elenco de squads (${quem.join(", ")}). Exclua esses squads antes.`
          : "Este agente não está mais arquivado. Recarregue a lista.";
      }
      if (gesto === "arquivar" && quem.length) {
        return `O agente está no elenco de ${quem.join(", ")}. Tire-o do squad antes de arquivar.`;
      }
    }
    if (e.status === 401 || e.status === 403) {
      return "Você não tem permissão para mexer no acervo de agentes.";
    }
    if (e.status >= 500) return "O serviço de agentes está indisponível no momento.";
  }
  return FALHA[gesto];
}
