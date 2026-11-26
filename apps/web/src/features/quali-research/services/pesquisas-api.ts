import { apiFetch } from "@/lib/api";
import type { BlocoDoRoteiro } from "@/features/research/services/entrevistas-api";

export interface PesquisaSetupResponse {
  /** UUID cunhado pelo servidor — vira o `correlation_id` e, depois, a PK da entrevista. */
  pesquisa_id: string;
}

export interface LoteResponse {
  /** Lote do clique: junta os rascunhos dos grupos para o teto contar 1 pesquisa. */
  lote_id: string;
}

export const pesquisasApi = {
  /**
   * Reserva a vaga do clique em "Criar questionário"/"Usar questionário salvo".
   *
   * 422 `limite_capacidade` quando o cliente já usou todas as pesquisas quali da
   * Capacidade. `loteId` é o lote já reservado nesta sessão de setup: o servidor
   * o devolve igual enquanto ele valer, e cunha outro senão.
   */
  reservarLote: (
    token: string | null,
    loteId: string | undefined,
    customerHeaders?: Record<string, string>,
  ): Promise<LoteResponse> =>
    apiFetch<LoteResponse>("/personas/pesquisas/lote", {
      token,
      headers: customerHeaders,
      method: "POST",
      body: JSON.stringify({ lote_id: loteId ?? null }),
    }),

  /**
   * Abre a sessão de setup de um grupo e recebe o id da pesquisa.
   *
   * O id é cunhado no servidor, e não aqui, porque ele vira a chave primária da
   * entrevista: um id escolhido pelo cliente poderia colidir com uma pesquisa
   * existente, inclusive de outro tenant.
   */
  abrirSetup: (
    token: string | null,
    grupoId: string,
    customerHeaders?: Record<string, string>,
    loteId?: string,
  ): Promise<PesquisaSetupResponse> =>
    apiFetch<PesquisaSetupResponse>("/personas/pesquisas/setup", {
      token,
      headers: customerHeaders,
      method: "POST",
      body: JSON.stringify({ grupo_id: grupoId, lote_id: loteId ?? null }),
    }),

  /**
   * Descarta um setup abandonado — roteiro gerado, pesquisa nunca iniciada.
   *
   * Só faz efeito em id ainda não adotado: uma pesquisa em curso é encerrada
   * pelo próprio backend ao fim da síntese. Responde 204 em qualquer caso.
   */
  descartarSetup: (
    token: string | null,
    pesquisaId: string,
    customerHeaders?: Record<string, string>,
  ): Promise<void> =>
    apiFetch<void>(`/personas/pesquisas/setup/${pesquisaId}`, {
      token,
      headers: customerHeaders,
      method: "DELETE",
    }),

  /**
   * Sobrescreve o questionário do rascunho da pesquisa (aberto no `abrirSetup`).
   * A geração já grava sozinha no backend; isto cobre a edição e o questionário
   * reaproveitado. 404 quando a pesquisa já começou ou foi descartada.
   */
  salvarQuestionario: (
    token: string | null,
    pesquisaId: string,
    blocos: BlocoDoRoteiro[],
    customerHeaders?: Record<string, string>,
  ): Promise<void> =>
    apiFetch<void>(`/personas/pesquisas/${pesquisaId}/questionario`, {
      token,
      headers: customerHeaders,
      method: "PUT",
      body: JSON.stringify({ blocos }),
    }),
};
