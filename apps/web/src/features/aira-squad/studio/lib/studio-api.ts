/**
 * Cliente de ESCRITA do Estúdio — a rota que a loja prometeu desde o primeiro dia.
 *
 * `studio-store.tsx` abre dizendo: *"quando elas nascerem, `studio-api.ts` troca o
 * reducer por `apiFetch` e os consumidores (hooks/telas) não mudam"*. Este é o arquivo,
 * com o nome que estava escrito lá.
 *
 * Mesmo transporte do resto do domínio (`squad-catalog.ts`, `squad-engine.ts`): passa
 * pela `apiFetch`, que resolve base URL, anexa `Authorization: Bearer`, cuida do CSRF e
 * refaz o pedido no 401 depois de renovar. `fetch` cru perderia as quatro coisas.
 *
 * ⚠ Não declare aqui campo de provider, modelo ou endpoint. O front NUNCA deve conhecer
 * a LLM que roda no backend, e o tipo do cliente é o primeiro lugar onde essa informação
 * reaparece se alguém a puser de volta — a mesma advertência que abre
 * `features/aira-squad/lib/triage-suggest.ts`.
 */

import { ApiError, apiFetch } from "@/lib/api";

import type { LinhaProposta, PedidoDoRoteiro, ResultadoDoEnsaio } from "./roteiro-de-chat";
import type { SquadPayload } from "./studio-payload";

/** O que o servidor devolve depois de gravar. */
export interface RespostaDaGravacao {
  slug: string;
  version: number;
  /** `draft` | `published` — o painel só produz `draft`. */
  status: string;
  /** `criar_identidade` | `criar_rascunho` | `atualizar_rascunho` | `inalterado`. */
  acao: string;
}

function caminhoDo(slug: string): string {
  return `/squad/studio/squads/${encodeURIComponent(slug)}`;
}

/**
 * Grava o squad autorado. Idempotente: salvar sem editar devolve `acao: "inalterado"`.
 *
 * Propaga `ApiError` — 409 (slug tomado), 422 (corpo inválido ou agente que este cliente
 * não enxerga) e 503 chegam ao chamador para virar mensagem na tela.
 */
export function salvarSquad(
  slug: string,
  payload: SquadPayload,
  token: string | null = null,
): Promise<RespostaDaGravacao> {
  return apiFetch<RespostaDaGravacao>(caminhoDo(slug), {
    method: "PUT",
    token,
    body: JSON.stringify(payload),
  });
}

/** O que o servidor devolve depois de publicar: a versão que virou `published` (e ativa). */
export interface RespostaDaPublicacao {
  slug: string;
  version: number;
  status: string;
}

/**
 * Publica o rascunho mais recente do squad (draft → published), que passa a ser a versão
 * ativa. O painel não conhece número de versão: o servidor escolhe o rascunho.
 *
 * Propaga `ApiError` — 409 (não há rascunho), 422 (o que bloqueia: sem fase, agente ou
 * dossiê não publicado) e 404 chegam ao chamador; `erroDaPublicacao` os traduz.
 */
export function publicarSquad(
  slug: string,
  token: string | null = null,
): Promise<RespostaDaPublicacao> {
  return apiFetch<RespostaDaPublicacao>(`${caminhoDo(slug)}/publish`, {
    method: "POST",
    token,
  });
}

/**
 * Despublica o squad: ele fica sem versão ativa (o motor deixa de rodá-lo) e com um rascunho
 * para editar e republicar — o servidor devolve esse rascunho. 409 = já não estava publicado.
 */
export function despublicarSquad(
  slug: string,
  token: string | null = null,
): Promise<RespostaDaPublicacao> {
  return apiFetch<RespostaDaPublicacao>(`${caminhoDo(slug)}/unpublish`, {
    method: "POST",
    token,
  });
}

/** Falha do despublicar → frase para a tela. */
export function erroDaDespublicacao(e: unknown): string {
  if (e instanceof ApiError && e.status === 409) return "O squad já não está publicado.";
  return erroDoEstudio(e, "Não foi possível despublicar o squad.");
}

/** Falha da publicação → frase para a tela. O que não é dela cai em `erroDoEstudio`. */
export function erroDaPublicacao(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 409) return "Não há rascunho para publicar: o squad já está publicado.";
    if (e.status === 422) {
      return "O squad ainda não pode ser publicado: confira as fases e se todo agente e dossiê da mesa está publicado.";
    }
  }
  return erroDoEstudio(e, "Não foi possível publicar o squad.");
}

/**
 * Pede à Flint o roteiro de chat deste squad (29/10): as mensagens de teste da sessão
 * de referência e o que se espera de cada resposta.
 *
 * O squad vai no corpo como está na tela: o rascunho pode nem estar gravado, e o
 * roteiro é sobre o que a pessoa está vendo. A rota responde 422 sem fases e 502 quando
 * a Flint não consegue escrever; nada é gravado por ela, o PUT grava só as validadas.
 */
/**
 * Ensaia o roteiro contra uma sessão concluída do squad (29/10): cada linha vai ao Q&A
 * da sala e um juiz diz se a resposta atende o esperado. Leva o `x-customer-id` porque a
 * sessão é do balde do cliente escolhido, como toda chamada de sessão.
 */
export async function ensaiarRoteiroDeChat(
  slug: string,
  sessionId: string,
  linhas: LinhaProposta[],
  token: string | null = null,
  customerId?: string | null,
): Promise<ResultadoDoEnsaio[]> {
  const corpo = await apiFetch<{ resultados: ResultadoDoEnsaio[] }>(
    `${caminhoDo(slug)}/rehearse-chat-script`,
    {
      method: "POST",
      token,
      headers: customerId ? { "x-customer-id": customerId } : undefined,
      body: JSON.stringify({ session_id: sessionId, linhas }),
    },
  );
  return corpo?.resultados ?? [];
}

export async function proporRoteiroDeChat(
  slug: string,
  pedido: PedidoDoRoteiro,
  token: string | null = null,
): Promise<LinhaProposta[]> {
  const corpo = await apiFetch<{ linhas: LinhaProposta[] }>(
    `${caminhoDo(slug)}/propose-chat-script`,
    { method: "POST", token, body: JSON.stringify(pedido) },
  );
  return corpo?.linhas ?? [];
}

/**
 * Falha do Estúdio → frase para a tela.
 *
 * Cada status é um modo de falha distinto, e quem está autorando precisa saber qual:
 * "tente de novo" só vale para o que é transitório, e um 409 pede uma AÇÃO (renomear),
 * não paciência. Molde: `suggestErrorMessage` de `lib/triage-suggest.ts`.
 */
export function erroDoEstudio(e: unknown, padrao = "Não foi possível salvar o squad."): string {
  if (e instanceof ApiError) {
    if (e.status === 409) {
      return "Já existe um squad com este identificador neste cliente. Renomeie para salvar.";
    }
    if (e.status === 422) {
      return "Há algo incompleto no squad — confira o nome e a mesa antes de salvar.";
    }
    if (e.status === 404) return "Este squad não existe mais.";
    if (e.status === 401 || e.status === 403) {
      return "Sua sessão expirou. Entre de novo para continuar.";
    }
    if (e.status === 429) return "O motor está sem vagas. Tente de novo em instantes.";
    if (e.status === 502) return "O orquestrador não conseguiu montar a mesa agora.";
    if (e.status === 503) return "O serviço de squads está indisponível no momento.";
  }
  return padrao;
}
