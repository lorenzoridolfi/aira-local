/**
 * Cliente das rotas de dossiê do Estúdio (`/squad/v1/dossiers*`, no api-ai-squad-v4).
 * Até 06/10 eram `/squad/v1/dossiers*`, que deixou de existir: o front se adapta ao
 * contrato da v1 (lista nua em snake_case, `PUT` de substituição inteira, 409 de uso com
 * `referenciado_por`). A tradução para o vocabulário da tela mora AQUI, na fronteira.
 *
 * Mesmo transporte e mesmo desenho de `studio-api.ts`, que é o molde: tudo passa pela
 * `apiFetch`, que resolve a base URL, anexa `Authorization: Bearer`, cuida do CSRF e
 * refaz o pedido no 401 depois de renovar. `fetch` cru perderia as quatro coisas.
 *
 * ⚠ Não declare aqui campo de provider, modelo ou endpoint. O front NUNCA deve conhecer
 * a LLM que roda no backend, e o tipo do cliente é o primeiro lugar onde essa informação
 * reaparece se alguém a puser de volta — a mesma advertência que abre `studio-api.ts`.
 *
 * ⚠ **Este módulo é transporte, e só.** Nada aqui toca o store: quem despacha é o
 * `use-studio-dossiers`, DEPOIS de a rota responder. A separação é o que garante que
 * uma escrita recusada não deixe a tela mostrando o que o banco não tem.
 */

import { ApiError, apiFetch } from "@/lib/api";
import { requestSingleFlightRefresh } from "@/lib/auth-session";
import { API_BASE } from "@/lib/env";
import { xhrUpload } from "@/lib/xhr-upload";

/* O 409 de uso da v1 é o MESMO das outras famílias (`referenciado_por[].entidade`): um
   parser só, o de `agents-api.ts` — como `methods-api.ts` já faz. */
import { bloqueadoresDe } from "./agents-api";
import type { DossierOrigin } from "./studio-types";

export { bloqueadoresDe };

export const ACERVO_DE_DOSSIES = "/squad/v1/dossiers";
const ACERVO = ACERVO_DE_DOSSIES;

function caminhoDo(slug: string): string {
  return `${ACERVO}/${encodeURIComponent(slug)}`;
}

/* `encodeURIComponent` no filename também: ele é o nome do arquivo `.md` e pode trazer
   acento, espaço ou `#`. Do lado do servidor ele NUNCA vira caminho de disco — é
   coluna — mas aqui ele é segmento de URL, e um `#` cru cortaria o pedido ao meio. */
function caminhoDaSlice(slug: string, filename: string): string {
  return `${caminhoDo(slug)}/slices/${encodeURIComponent(filename)}`;
}

/* ── O que a rota devolve ─────────────────────────────────────────────────── */

/** Um documento na LISTA da v1, como chega (snake_case) — **sem** `body`. */
export interface SliceDaListaV1 {
  filename: string;
  slice: string;
  ordinal: number;
  sources: string[];
  /** Descrição própria do documento; `null` = sem uma (a tela deriva das fontes). */
  description?: string | null;
  size: number;
  updated_at: string | null;
}

/** Um dossiê na LISTA da v1, como chega. A lista é um ARRAY CRU — sem envelope
    `{ dossiers }` (era o formato da rota antiga). */
export interface DossieDaListaV1 {
  slug: string;
  name: string;
  description: string | null;
  version: number;
  status: string;
  updated_at: string | null;
  slices_count: number;
  sources: string[];
  origin: DossierOrigin;
  slices: SliceDaListaV1[];
}

export type RespostaDoAcervo = DossieDaListaV1[];

/** Um documento na LISTAGEM, já no vocabulário da tela — **sem** `body`. */
export interface SliceDoAcervo {
  filename: string;
  slice: string;
  ordinal: number;
  sources: string[];
  description: string | null;
  /** `octet_length(body)` — bytes, não caracteres. */
  size: number;
  /** ISO, ou `null` quando a versão não tem data publicada. */
  updatedAt: string | null;
}

export interface DossieDoAcervo {
  slug: string;
  name: string;
  description: string;
  sources: string[];
  origin: DossierOrigin;
  updatedAt: string | null;
  slices: SliceDoAcervo[];
}

/**
 * A lista da v1 no vocabulário da tela: `updated_at` → `updatedAt`, `description` nula →
 * `""`, e `sources`/`slices` ausentes → `[]`. É a ÚNICA tradução — `listarDossiers` e o
 * `useFetch` do `use-studio-dossiers` passam os dois por aqui.
 */
export function acervoDaLista(res: RespostaDoAcervo | null): DossieDoAcervo[] {
  return (Array.isArray(res) ? res : []).map((d) => ({
    slug: d.slug,
    name: d.name,
    description: d.description ?? "",
    sources: d.sources ?? [],
    origin: d.origin,
    updatedAt: d.updated_at ?? null,
    slices: (d.slices ?? []).map((sl) => ({
      filename: sl.filename,
      slice: sl.slice,
      ordinal: sl.ordinal,
      sources: sl.sources ?? [],
      description: sl.description ?? null,
      size: sl.size,
      updatedAt: sl.updated_at ?? null,
    })),
  }));
}

/** Um documento na FICHA da v1 — COM `body` (`DossierSliceIn` do servidor). */
export interface SliceDaFichaV1 {
  filename: string;
  slice: string;
  ordinal: number;
  sources: string[];
  body: string | null;
  description?: string | null;
}

/** A FICHA da v1 (`GET /{slug}`): o corpo que o `PUT` aceita mais os metadados de versão. */
export interface FichaDoDossieV1 {
  slug: string;
  name: string;
  description: string | null;
  sources: string[];
  index_body: string | null;
  slices: SliceDaFichaV1[];
  version: number;
  status: string;
  updated_at: string;
  published_at: string | null;
}

/** O corpo de UM documento. É a única resposta em que `body` sai do serviço. */
export interface CorpoDaSlice {
  dossier: string;
  filename: string;
  slice: string;
  body: string;
  description?: string | null;
}

/** O que o servidor devolve depois de gravar um dossiê. */
export interface RespostaDaGravacao {
  slug: string;
  version: number;
  /** `draft` | `published` — no dossiê toda versão nasce publicada. */
  status: string;
  /** `criar_identidade` | `criar_rascunho` | `atualizar_rascunho` | `inalterado`. */
  acao: string;
}

/** Idem, para a slice: o endereço dela são DUAS partes, não um slug. */
export interface RespostaDaSliceGravada {
  dossier: string;
  filename: string;
  version: number;
  status: string;
  acao: string;
}

/** Quem impede o arquivamento — o `referenciado_por` do 409 de uso (R25), com
    `entidade` normalizada para `tipo` pelo `bloqueadoresDe` de `agents-api.ts`. */
export interface Bloqueador {
  /** A `entidade` que referencia; o campo existe para a frase não precisar adivinhar. */
  tipo: string;
  slug: string;
  name: string;
}

/* ── O que a tela envia ───────────────────────────────────────────────────── */

/** Os campos de VERSÃO do dossiê. Renomear a pasta é editar `name`. Já no vocabulário
    da v1 (`DossierIn`): vão ao corpo como estão. */
export interface DadosDoDossie {
  name: string;
  description?: string;
  sources?: string[];
  index_body?: string;
}

/** O documento como a tela o envia. **Sem `ordinal`**: quem numera é o servidor, e a
    tela não tem gesto de reordenar — mandá-lo é 422. */
export interface DadosDaSlice {
  slice: string;
  body: string;
  sources?: string[];
  /** Ausente = o servidor mantém a atual (upload e renomear não a apagam); em branco a
      limpa. */
  description?: string;
}

/* ── As leituras ─────────────────────────────────────────────────────── */

export async function listarDossiers(
  token: string | null = null,
): Promise<DossieDoAcervo[]> {
  return acervoDaLista(await apiFetch<RespostaDoAcervo>(ACERVO, { token }));
}

export function lerDossie(
  slug: string,
  token: string | null = null,
): Promise<FichaDoDossieV1> {
  return apiFetch<FichaDoDossieV1>(caminhoDo(slug), { token });
}

export function lerSlice(
  slug: string,
  filename: string,
  token: string | null = null,
): Promise<CorpoDaSlice> {
  return apiFetch<CorpoDaSlice>(caminhoDaSlice(slug, filename), { token });
}

/* ── As quatro escritas do dossiê ─────────────────────────────────────────── */

export function criarDossie(
  slug: string,
  dados: DadosDoDossie,
  token: string | null = null,
): Promise<RespostaDaGravacao> {
  return apiFetch<RespostaDaGravacao>(ACERVO, {
    method: "POST",
    token,
    body: JSON.stringify({ slug, ...dados }),
  });
}

/**
 * O corpo do `PUT` a partir da ficha: SÓ os campos do `DossierIn` da v1.
 *
 * Lista do que vai, e não do que sai: o corpo tem `extra="forbid"`, e a ficha pode trazer
 * metadado que o servidor carimba (`version`, `status`, `updated_at`, `published_at`,
 * `id`, `ingestion_status`…). Enumerar o permitido não quebra quando surgir um metadado
 * novo na resposta.
 */
function corpoDaFicha(ficha: FichaDoDossieV1, dados: DadosDoDossie) {
  return {
    slug: ficha.slug,
    name: dados.name,
    description: dados.description ?? ficha.description ?? null,
    sources: dados.sources ?? ficha.sources ?? [],
    index_body: dados.index_body ?? ficha.index_body ?? null,
    slices: (ficha.slices ?? []).map((sl) => ({
      filename: sl.filename,
      slice: sl.slice,
      ordinal: sl.ordinal,
      sources: sl.sources ?? [],
      body: sl.body ?? null,
      /* O `PUT` do dossiê regrava TODA fatia: sem a descrição aqui, renomear o dossiê
         apagaria a de cada documento. */
      description: sl.description ?? null,
    })),
  };
}

/**
 * Renomear é isto: `name` é campo de versão, o `slug` (o endereço) não muda.
 *
 * **GET fresco → troca → PUT**, como `salvar-fases-v3.ts`: o `PUT` da v1 SUBSTITUI o
 * dossiê inteiro e exige TODAS as slices atuais (sem elas é 422). A tela não tem o
 * corpo das slices (a lista não o traz), então montar o corpo pelo store apagaria o
 * conteúdo — lê-se a ficha atual e só os campos editados mudam.
 */
export async function editarDossie(
  slug: string,
  dados: DadosDoDossie,
  token: string | null = null,
): Promise<RespostaDaGravacao> {
  const ficha = await lerDossie(slug, token);
  return apiFetch<RespostaDaGravacao>(caminhoDo(slug), {
    method: "PUT",
    token,
    body: JSON.stringify(corpoDaFicha(ficha, dados)),
  });
}

/** Arquiva a pasta e o que está dentro. **Não apaga** — e recusa com 409 quando um
    agente cita o dossiê. */
export function arquivarDossie(slug: string, token: string | null = null): Promise<void> {
  return apiFetch<void>(caminhoDo(slug), { method: "DELETE", token });
}

/** Devolve a ficha restaurada; quem chama recarrega o acervo e não a usa. */
export function restaurarDossie(
  slug: string,
  token: string | null = null,
): Promise<FichaDoDossieV1> {
  return apiFetch<FichaDoDossieV1>(`${caminhoDo(slug)}/restore`, { method: "POST", token });
}

/* ── As três escritas do documento ────────────────────────────────────────── */

/** Cria (201) ou salva (200) — o cliente não distingue, porque quem chama recarrega o
    acervo nos dois casos. `acao: "inalterado"` diz que nada foi gravado. */
export function gravarSlice(
  slug: string,
  filename: string,
  dados: DadosDaSlice,
  token: string | null = null,
): Promise<RespostaDaSliceGravada> {
  return apiFetch<RespostaDaSliceGravada>(caminhoDaSlice(slug, filename), {
    method: "PUT",
    token,
    body: JSON.stringify(dados),
  });
}

/** Tira o documento do dossiê (204). A v4 ganhou a rota em 23/10: o documento sai do
    acervo e do RAG, o histórico fica no banco. Um agente que o declara por nome recusa
    com o 409 do arquivar (`referenciado_por`), que vira o diálogo de bloqueio. */
export function arquivarSlice(
  slug: string,
  filename: string,
  token: string | null = null,
): Promise<void> {
  return apiFetch<void>(caminhoDaSlice(slug, filename), { method: "DELETE", token });
}

/** Muda o documento de pasta preservando id, versões e os vínculos dos agentes — é por
    isto que mover é rota própria, e não apagar + criar do outro lado. */
export function moverSlice(
  slug: string,
  filename: string,
  para: string,
  token: string | null = null,
): Promise<void> {
  return apiFetch<void>(`${caminhoDaSlice(slug, filename)}/move`, {
    method: "POST",
    token,
    body: JSON.stringify({ para }),
  });
}

/* ── Falha → frase ────────────────────────────────────────────────────────── */

/**
 * O corpo do erro, quando ele é JSON.
 *
 * ⚠ **`ApiError` carrega só `status` e `message`** (`lib/api.ts`), e `message` é o TEXTO
 * cru da resposta. Não há campo de corpo para ler, então o `detail` do 409 sai daqui —
 * de um parse do próprio `message`. Feio e deliberado: `lib/api.ts` é fronteira
 * 🟡, e alargar o `ApiError` para esta tela mexeria no transporte de todo o app. Se um
 * dia ele ganhar `body`, este parse some e só este arquivo muda.
 */
function corpoDoErro(e: ApiError): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(e.message);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function detalheDo(e: ApiError): string {
  const detalhe = corpoDoErro(e)?.detail;
  return typeof detalhe === "string" ? detalhe : "";
}

/** O 409 do mover: o dossiê de destino já tem um documento com aquele nome (a checagem
    do caso de uso, ou o índice único quando dois gestos se cruzam). */
function ehNomeTomadoNoDestino(e: ApiError): boolean {
  return /already exists in dossier|already has a document/.test(detalheDo(e));
}

/** O 409 de origem: escrever num dossiê que veio do repositório do motor. */
function ehDeOutraOrigem(e: ApiError): boolean {
  return detalheDo(e).includes("motor");
}

/** "por Ana e Bruno", "por Ana, Bruno e mais 3" — a lista inteira num toast vira
    parágrafo, e o diálogo de apagar mostra os nomes um a um de qualquer forma. */
function fraseDeUso(nomes: string[]): string {
  const quem =
    nomes.length > 2
      ? `${nomes.slice(0, 2).join(", ")} e mais ${nomes.length - 2}`
      : nomes.join(" e ");
  return `Está em uso por ${quem}. Desfaça o vínculo antes de apagar.`;
}

/**
 * Falha do acervo → frase para a tela.
 *
 * ⚠ **O 409 tem QUATRO causas distintas aqui**, e cada uma pede uma AÇÃO diferente de
 * quem está na tela: renomear (o identificador já existe, ou o nome do documento já existe
 * no dossiê para onde ele ia), desfazer um vínculo (está em uso) ou desistir (o material é
 * do repositório). Um "conflito, tente de novo" para os
 * três mandaria a pessoa repetir o gesto que acabou de ser recusado. Elas se distinguem
 * pelo CORPO: `referenciado_por` presente é uso; `detail` citando o motor é origem;
 * `ARQUIVADO` no `detail` é identificador de um dossiê arquivado (a saída é restaurar);
 * o resto é identificador tomado.
 *
 * Molde: `erroDoEstudio` de `studio-api.ts`.
 */
/** A extração no servidor (item 7.5, 31/10): PDF e Office viram texto, que entra no
    dossiê pelo `PUT` da slice. Nada é gravado na extração. */
export const EXTRAIR_TEXTO = "/squad/v1/rag/extract-text";

/** O que a tela diz quando a extração não deu, pelo status da rota. */
export function erroDaExtracao(status: number): string {
  switch (status) {
    case 415:
      return "Formato não aceito. Envie PDF, DOCX, PPTX, XLSX, Markdown ou texto.";
    case 413:
      return "O arquivo é grande demais para o acervo.";
    case 422:
      return "Não encontramos texto legível neste arquivo.";
    case 401:
    case 403:
      return "Sua sessão não pode gravar no acervo.";
    default:
      return "Não foi possível ler o arquivo agora. Tente de novo.";
  }
}

/**
 * O texto de um PDF ou Office, extraído no servidor. Os bytes vão crus
 * (`application/octet-stream`, nome em `?filename=`), como os anexos da home: multipart
 * pelo gateway chega vazio. Lança `Error` com a frase da tela quando não dá.
 */
export async function extrairTexto(file: File, token: string | null): Promise<string> {
  const send = (bearer: string | null) =>
    xhrUpload(`${API_BASE}${EXTRAIR_TEXTO}?filename=${encodeURIComponent(file.name)}`, file, {
      headers: {
        "Content-Type": "application/octet-stream",
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
    });
  let { status, json } = await send(token);
  // Fora do `apiFetch`: o token vencido daria 401. UM refresh e UM reenvio, como lá.
  if (status === 401 && token) {
    const renovado = await requestSingleFlightRefresh();
    if (renovado) ({ status, json } = await send(renovado));
  }
  const texto = (json as { text?: unknown } | null)?.text;
  if (status >= 200 && status < 300 && typeof texto === "string") return texto;
  throw new Error(erroDaExtracao(status));
}

export function erroDoDossie(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 409) {
      const bloqueadores = bloqueadoresDe(e);
      if (bloqueadores.length) return fraseDeUso(bloqueadores.map((b) => b.name));
      if (ehDeOutraOrigem(e)) {
        return "Este material vem do repositório do motor e não se edita por aqui.";
      }
      if (ehNomeTomadoNoDestino(e)) {
        return "O dossiê de destino já tem um documento com este nome. Renomeie um dos dois antes de mover.";
      }
      if (detalheDo(e).includes("ARQUIVADO")) {
        return "Já existe um dossiê arquivado com este identificador. Restaure-o em vez de criar outro.";
      }
      return "Já existe um dossiê com este identificador. Escolha outro nome.";
    }
    if (e.status === 422) {
      return "Há algo incompleto — confira o nome e o conteúdo antes de salvar.";
    }
    if (e.status === 404) return "Este dossiê não existe mais. Recarregue a lista.";
    if (e.status === 401 || e.status === 403) {
      return "Você não tem permissão para editar o acervo de dossiês.";
    }
    if (e.status === 503) return "O serviço de dossiês está indisponível no momento.";
  }
  return "Não foi possível salvar o dossiê.";
}
