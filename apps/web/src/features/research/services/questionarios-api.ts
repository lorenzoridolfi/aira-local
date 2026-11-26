/**
 * questionarios-api.ts — o questionário das pesquisas do cliente, para reaproveitar.
 *
 * Por cliente, como as entrevistas: o tenant vem do token e, para usuário MJV,
 * do `x-customer-id`. Cada pesquisa guarda a versão atual do seu questionário
 * (`entrevistas.questionario`); esta lista traz o das pesquisas já iniciadas.
 */
import { apiFetch } from "@/lib/api";
import { tenantHeaders, type BlocoDoRoteiro } from "./entrevistas-api";

/** O questionário de uma pesquisa iniciada do cliente, para reaproveitar no setup. */
export interface QuestionarioDePesquisa {
  id: string;
  nome: string | null;
  criado_em: string | null;
  grupo: { id: string; label: string; tipo: string } | null;
  blocos: BlocoDoRoteiro[];
}

/**
 * `GET /personas/pesquisas/questionarios`: o questionário das pesquisas
 * iniciadas do cliente, da mais recente à mais antiga (até 50).
 */
export function fetchQuestionariosDePesquisas(
  token: string | null,
  customerId?: string | null,
): Promise<QuestionarioDePesquisa[]> {
  return apiFetch<QuestionarioDePesquisa[]>("/personas/pesquisas/questionarios", {
    token,
    headers: tenantHeaders(customerId),
  });
}
