/**
 * Cliente da triagem: times sugeridos pela LLM para um desafio.
 *
 * Substitui o `select-squad.ts`, que ranqueava por keywords AQUI no navegador partindo
 * de um time default hardcoded. Agora quem escolhe é o backend (`POST /squad/v1/session/suggestions`),
 * sobre o catálogo real. Sem fallback local: falha da chamada é falha da triagem — a UI
 * mostra o erro e não oferece Executar (decisão D2 em context.md).
 *
 * Mesmo transporte de `squad-catalog.ts`/`squad-engine.ts`: `apiFetch` anexa o Bearer e
 * faz o retry de refresh no 401.
 */

import { apiFetch, ApiError } from "@/lib/api";
import { attachmentIdsBody, tenantHeaders } from "./squad-engine";

/** Um time sugerido. `engineSlug` é o que vai no POST /squad/sessions ao Executar —
    vem do catálogo no servidor, não do texto do modelo. */
export interface SquadSuggestion {
  squadId: string;
  engineSlug: string;
  name: string;
  /** Justificativa da LLM (1 frase) — exibida ao lado do time na tela. */
  rationale: string;
}

/* ⚠ Não declare aqui campo de provider/modelo. O front NUNCA deve conhecer a LLM que
   roda no backend: saber o fornecedor e o modelo é informação de operação, e o tipo do
   cliente é o primeiro lugar onde ela reaparece se alguém a puser de volta no schema. */
interface SuggestResponse {
  suggestions: SquadSuggestion[];
}

/** Quantos times pedir. O servidor aceita 1..5 e nunca completa a lista para atingir
    o limite: menos times aderentes = menos sugestões. */
export const SUGGEST_LIMIT = 3;

/**
 * Times mais aderentes ao desafio, ordenados (a posição É o ranking).
 *
 * Só entram os times DO cliente: o servidor recorta pelo tenant efetivo, e para o
 * `mjv-admin` esse tenant é o `x-customer-id` — por isso o cliente selecionado vai aqui,
 * igual ao `createSquadSession` que executa a sugestão. Cliente sem time próprio → `[]`.
 *
 * Com `attachmentIds`, o servidor sugere sobre o desafio composto com o resumo dos anexos
 * (ANX-12) — o mesmo que a sessão vai receber.
 *
 * Propaga `ApiError` — 502 (LLM fora / nenhum time válido), 503 (catálogo fora), 422
 * (desafio vazio), 404 (anexo de outro cliente) e 409 `ATTACHMENT_NOT_READY`
 * (`isAttachmentNotReady`) chegam ao chamador para virar mensagem na tela.
 */
export async function suggestSquads(
  challenge: string,
  token: string | null = null,
  limit: number = SUGGEST_LIMIT,
  customerId?: string | null,
  attachmentIds?: string[],
): Promise<SquadSuggestion[]> {
  const body = await apiFetch<SuggestResponse>("/squad/v1/session/suggestions", {
    method: "POST",
    token,
    headers: tenantHeaders(customerId),
    body: JSON.stringify({ challenge, limit, ...attachmentIdsBody(attachmentIds) }),
  });
  return body?.suggestions ?? [];
}

/**
 * Falha da triagem → frase para a tela.
 *
 * Cada status é um modo de falha distinto, e o usuário precisa saber qual: "tente de
 * novo" só faz sentido para o que é transitório. Nenhum deles leva a um time assumido.
 */
export function suggestErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 503) return "O catálogo de times está indisponível no momento.";
    if (e.status === 502) return "O orquestrador não conseguiu sugerir um time agora.";
    if (e.status === 401 || e.status === 403) {
      return "Sua sessão expirou. Entre de novo para continuar.";
    }
    if (e.status === 429) return "O motor está sem vagas. Tente de novo em instantes.";
  }
  return "Não foi possível concluir a triagem.";
}
