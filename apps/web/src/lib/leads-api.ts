/**
 * leads-api.ts — captura de lead a partir dos resultados de uma pesquisa.
 *
 * O contato informado no modal "Enviar por email" é gravado na tabela `leads`
 * da api-app, amarrado à sessão que gerou a pesquisa (entrevista quali ou
 * sessão de AI Squad). O tenant e o autor saem dos headers que o gateway
 * injeta — o corpo carrega só o que o usuário digitou.
 */
import { apiFetch } from "@/lib/api";

export type LeadSourceType = "quali-research" | "ai-squad-session";

export interface CriarLeadPayload {
  name: string;
  email: string;
  /** Id da entrevista quali ou da sessão de AI Squad. */
  sessionId: string;
  sourceType?: LeadSourceType;
}

export interface LeadCriadoDTO {
  id: string;
}

/** `POST /app/leads` → `{ id }`. Erros chegam como `ApiError` do `apiFetch`. */
export function criarLead(
  payload: CriarLeadPayload,
  token: string | null,
): Promise<LeadCriadoDTO> {
  return apiFetch<LeadCriadoDTO>("/app/leads", {
    token,
    method: "POST",
    body: JSON.stringify(payload),
  });
}
