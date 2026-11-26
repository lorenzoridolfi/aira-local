/**
 * Cliente das rotas de método do Estúdio (`/squad/v1/methods*`, no api-ai-squad-v4).
 * Até 06/10 eram `/squad/studio/methods*`, que deixou de existir.
 *
 * Mesmo transporte e mesmo desenho de `dossiers-api.ts`: tudo passa pela `apiFetch`, que
 * resolve base URL, `Authorization`, CSRF e o refresh no 401.
 *
 * ⚠ **O escopo é do header, e o header é obrigatório aqui.** O servidor recorta por
 * tenant pelo header: com `x-customer-id`, a lista soma aos compartilhados os métodos do
 * cliente selecionado (`shared: false`) e a ficha procura primeiro no cliente; sem ele,
 * só o acervo compartilhado. O `POST` vai SEM o header (ver `useEstanteDeMetodos`).
 *
 * ⚠ **Este módulo é transporte, e só.** Quem despacha para o store é o
 * `useEstanteDeMetodos`, DEPOIS de a rota responder.
 */

import { ApiError, apiFetch } from "@/lib/api";

import { bloqueadoresDe, type Bloqueador } from "./agents-api";

/* O 409 de uso desta rota fala a língua da v3 (`referenciado_por[].entidade`), e é o
   parser de `agents-api.ts` que a entende — reusado, não copiado (F-4 de lá). */
export { bloqueadoresDe };
export type { Bloqueador };

export const ESTANTE_DE_METODOS = "/squad/v1/methods";

/* ── O que a rota devolve ─────────────────────────────────────────────────── */

/** Um método na LISTA — **sem** `body`. */
export interface MetodoDaEstante {
  slug: string;
  name: string;
  kind: string;
  description: string | null;
  sources: string[];
  modes: string[];
  visual_artifact_path: string | null;
  version: number;
  status: string;
  /** ISO. */
  updated_at: string;
  published_at: string | null;
  /** `octet_length(body)` — bytes, não caracteres. */
  size: number;
  /** `true` = do acervo compartilhado da MJV · `false` = do tenant. */
  shared: boolean;
  /** Os componentes do entregável que o método gera (`gera:` do card), desde 29/10
      (Frente B, T10). Opcional porque a rota de antes não o traz: aí vale o `gera:` da
      fixture (`metodosDaEstante`). */
  generates?: string[];
}

/** A lista é um ARRAY CRU — sem envelope `{ methods }` (era o formato da rota antiga). */
export type RespostaDaEstante = MetodoDaEstante[];

/** A FICHA — o mesmo da lista, COM `body`. */
export interface MetodoFicha extends MetodoDaEstante {
  /** O card sem o frontmatter. `null` no método criado pelo Estúdio sem corpo. */
  body: string | null;
}

/** O que o servidor devolve depois de gravar. */
export interface RespostaDaGravacao {
  slug: string;
  version: number;
  status: string;
  acao: string;
}

/* ── O que a tela envia ───────────────────────────────────────────────────── */

/** O corpo do `POST` (`MethodCorpo` da v3). Chave desconhecida é 422. */
export interface MetodoNovo {
  slug: string;
  name: string;
  kind: "technique" | "framework" | "rubric";
  description?: string | null;
  modes?: string[];
}

/* ── Escrita ──────────────────────────────────────────────────────────────── */

export function criarMetodo(
  dados: MetodoNovo,
  token: string | null = null,
  headers?: Record<string, string>,
): Promise<RespostaDaGravacao> {
  return apiFetch<RespostaDaGravacao>(ESTANTE_DE_METODOS, {
    method: "POST",
    token,
    headers,
    body: JSON.stringify(dados),
  });
}

/** O que a ficha do método edita: o resto (corpo, fontes, artefato, schema) volta como o
    banco o tem. */
export type MetodoEditado = Pick<MetodoNovo, "name" | "kind" | "description" | "modes">;

/** O que a ficha devolve e o corpo do `PUT` não aceita (`extra="forbid"`). */
const METADADOS_DO_METODO = ["version", "status", "updated_at", "published_at", "size", "shared"] as const;

/**
 * Atualiza o método — GET da ficha → troca → `PUT /{slug}` (22/10). O `PUT` recebe o método
 * INTEIRO, e montar o corpo só com o que a ficha edita apagaria o corpo do card em silêncio.
 * Grava no acervo compartilhado, como o `criarMetodo` (D-13): sem `customerHeaders` no PUT.
 */
export async function atualizarMetodo(
  slug: string,
  troca: MetodoEditado,
  token: string | null = null,
  headers?: Record<string, string>,
): Promise<RespostaDaGravacao> {
  const ficha = await lerMetodo(slug, token, headers);
  const corpo: Record<string, unknown> = { ...ficha, ...troca, slug };
  for (const chave of METADADOS_DO_METODO) delete corpo[chave];
  return apiFetch<RespostaDaGravacao>(caminhoDo(slug), {
    method: "PUT",
    token,
    body: JSON.stringify(corpo),
  });
}

/** `GET /{slug}/usage`: quem referencia o método. Vazio = livre. */
export interface RespostaDoUso {
  referenciado_por: { entidade: string; slug: string; name: string }[];
}

const caminhoDo = (slug: string) => `${ESTANTE_DE_METODOS}/${encodeURIComponent(slug)}`;

/** A ficha com o corpo — o que "Baixar" precisa e a lista não traz (ela fica sem `body` de
    propósito). Leitura: aberta a todo autenticado, recortada pelo tenant do header. */
export function lerMetodo(
  slug: string,
  token: string | null = null,
  headers?: Record<string, string>,
): Promise<MetodoFicha> {
  return apiFetch<MetodoFicha>(caminhoDo(slug), { token, headers });
}

/** O aviso ANTES de apagar: agentes e squads ativos que usam o método, já como
    `Bloqueador` (o mesmo tipo do 409, para a tela ter uma lista só). Só `mjv-admin`. */
export async function usoDoMetodo(
  slug: string,
  token: string | null = null,
  headers?: Record<string, string>,
): Promise<Bloqueador[]> {
  const r = await apiFetch<RespostaDoUso>(`${caminhoDo(slug)}/usage`, { token, headers });
  return (r?.referenciado_por ?? []).map((ref) => ({
    tipo: ref.entidade,
    slug: ref.slug,
    name: ref.name,
  }));
}

/** Arquiva — **não apaga** (soft delete). Recusa com 409 + `referenciado_por` quando um
    agente ou squad ativo usa o método; o servidor refaz a checagem do `usoDoMetodo`. */
export function arquivarMetodo(
  slug: string,
  token: string | null = null,
  headers?: Record<string, string>,
): Promise<void> {
  return apiFetch<void>(caminhoDo(slug), { method: "DELETE", token, headers });
}

/** Falha de apagar → frase. O 409 de uso não passa por aqui: vira diálogo. */
export function erroAoApagarMetodo(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 404) return "Este método não existe mais. Recarregue a lista.";
    if (e.status === 401 || e.status === 403) {
      return "Você não tem permissão para apagar métodos.";
    }
    if (e.status === 503) return "O serviço de métodos está indisponível no momento.";
  }
  return "Não foi possível apagar o método.";
}

/** Falha de baixar → frase. */
export function erroAoBaixarMetodo(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 404) return "Este método não existe mais. Recarregue a lista.";
    if (e.status === 503) return "O serviço de métodos está indisponível no momento.";
  }
  return "Não foi possível baixar o método.";
}

/** A recusa da rota como frase para o toast. */
/** Falha de salvar a ficha → frase. */
export function erroAoSalvarMetodo(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 404) return "Este método não está mais na biblioteca.";
    if (e.status === 422) return "Há algo incompleto — confira o nome e o tipo antes de salvar.";
    if (e.status === 401 || e.status === 403) return "Você não tem permissão para editar métodos.";
    if (e.status === 503) return "O serviço de métodos está indisponível no momento.";
  }
  return "Não foi possível salvar o método.";
}

export function erroDoMetodo(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 409) return "Já existe um método com este nome. Escolha outro.";
    if (e.status === 422) return "Há algo incompleto — confira o nome antes de criar.";
    if (e.status === 401 || e.status === 403) {
      return "Você não tem permissão para criar métodos.";
    }
    if (e.status === 503) return "O serviço de métodos está indisponível no momento.";
  }
  return "Não foi possível criar o método.";
}
