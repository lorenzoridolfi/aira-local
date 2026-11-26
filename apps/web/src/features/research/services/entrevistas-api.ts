/**
 * entrevistas-api.ts — listagem de pesquisas Quali (entrevistas) do backend real.
 *
 * No domínio do produto, "pesquisa" (front) ≡ "entrevista" (api-personas). A
 * listagem é escopada pelo tenant resolvido no backend; para usuários MJV
 * (cross-tenant) o customer atual é enviado em `x-customer-id`.
 */
import { apiFetch } from "@/lib/api";
import { baixarRelatorioLlm, type RelatorioLlm } from "@/lib/relatorio-llm";
import { trimHyphens } from "@/lib/slugify";
import type { QualiCardData } from "@/features/research/components/QualiCard";
import type { QuestionnaireBlock } from "@/mocks";
import type { ReviewState } from "@/providers/ReviewContext";
import type { Amostra, EntrevistaResultado, SinteseGeral } from "@/features/users/types";

export interface EntrevistaDTO {
  id: string;
  nome: string;
  status: string;
  criado_em: string;
  total_personas: number;
  processadas: number;
  /** Tag da pesquisa (single-select na tela, lista no contrato, como a do grupo). */
  tags?: string[] | null;
  /**
   * Grupo das personas entrevistadas. `null` quando não há de onde tirá-lo
   * (personas apagadas ou sem grupo).
   */
  grupo?: { id: string; label: string; tipo?: "b2b" | "b2c" | null } | null;
}

/**
 * Detalhe de uma entrevista para edição. `roteiro` vem serializado (string do
 * roteiro estruturado `{ blocos: [...] }`) ou `null`; `grupo` é o nome derivado
 * das personas (best-effort) ou `null`. Ref: quali-entrevistas-editar-apagar.
 */
export interface EntrevistaDetalheDTO {
  id: string;
  nome: string;
  status: string;
  criado_em: string;
  roteiro: string | null;
  /** Objetivo da pesquisa (briefing). `null` para pesquisas antigas sem objetivo capturado. */
  objetivo: string | null;
  grupo: string | null;
  total_personas: number;
  processadas: number;
  tags?: string[] | null;
}

/** Campos editáveis no modo edição do wizard. Ao menos um deve ser enviado. */
export interface AtualizarEntrevistaPayload {
  nome?: string;
  roteiro?: string;
  /** `[]` tira a tag. */
  tags?: string[];
}

/** Mapeia o DTO do backend para o shape consumido pelos cards da Home Quali. */
export function entrevistaToQualiCard(e: EntrevistaDTO): QualiCardData {
  return {
    id: e.id,
    title: e.nome,
    generated_at: e.criado_em,
    participants: e.total_personas,
    tags: e.tags ?? [],
    groupName: e.grupo?.label,
    groupType: e.grupo?.tipo,
  };
}

/**
 * Lista as entrevistas do tenant atual. `customerId` (currentTenantId do
 * TenantProvider) só é necessário para usuários MJV; quando informado, vai como
 * header `x-customer-id` e é validado no backend contra mjv_customer_assignments.
 */
export function fetchEntrevistas(
  token: string | null,
  customerId?: string | null,
): Promise<EntrevistaDTO[]> {
  return apiFetch<EntrevistaDTO[]>("/personas/entrevistas", {
    token,
    headers: customerId ? { "x-customer-id": customerId } : undefined,
  });
}

/** Header `x-customer-id` quando há customer atual (igual a `fetchEntrevistas`). */
export function tenantHeaders(
  customerId?: string | null,
): Record<string, string> | undefined {
  return customerId ? { "x-customer-id": customerId } : undefined;
}

/**
 * Apaga (soft-delete) uma entrevista. Tenant-scoped no backend; idempotente.
 * `DELETE /personas/entrevistas/{id}` → `{status, message}`.
 */
export function deleteEntrevista(
  id: string,
  token: string | null,
  customerId?: string | null,
): Promise<void> {
  return apiFetch<void>(`/personas/entrevistas/${id}`, {
    token,
    method: "DELETE",
    headers: tenantHeaders(customerId),
  });
}

/**
 * Busca o detalhe de uma entrevista para edição (`roteiro` + `grupo`).
 * `GET /personas/entrevistas/{id}`. Apagada/inexistente → 404 (ApiError).
 */
export function fetchEntrevista(
  id: string,
  token: string | null,
  customerId?: string | null,
): Promise<EntrevistaDetalheDTO> {
  return apiFetch<EntrevistaDetalheDTO>(`/personas/entrevistas/${id}`, {
    token,
    headers: tenantHeaders(customerId),
  });
}

/**
 * Atualiza `nome`/`roteiro` de uma entrevista (modo edição do wizard).
 * `PUT /personas/entrevistas/{id}`. Tenant-scoped; não re-processa.
 */
export function updateEntrevista(
  id: string,
  payload: AtualizarEntrevistaPayload,
  token: string | null,
  customerId?: string | null,
): Promise<EntrevistaDetalheDTO> {
  return apiFetch<EntrevistaDetalheDTO>(`/personas/entrevistas/${id}`, {
    token,
    method: "PUT",
    body: JSON.stringify(payload),
    headers: tenantHeaders(customerId),
  });
}

/**
 * Relatório de uso da LLM da pesquisa (`GET /personas/entrevistas/{id}/llm-report`, spec
 * `api-personas-relatorio-llm-pesquisa`, PRP-07/10), só para `mjv-admin`. Mesmo escopo de
 * tenant das outras chamadas da entrevista. Download, refresh no 401 e 404 com o `detail`:
 * ver `baixarRelatorioLlm`. Nome: `relatorio-llm-pesquisa-<AAAA-MM-DD>-<id curto>.md`.
 */
export function exportarRelatorioLlmPesquisa(
  id: string,
  token: string | null,
  customerId?: string | null,
): Promise<RelatorioLlm> {
  return baixarRelatorioLlm(
    `/personas/entrevistas/${id}/llm-report`,
    "relatorio-llm-pesquisa",
    id,
    token,
    tenantHeaders(customerId),
  );
}

/** Converte um título de bloco em slug curto e estável para compor o id. */
function slugTitulo(titulo: string): string {
  return trimHyphens(
    titulo
      .toLowerCase()
      .normalize("NFD")
      .replaceAll(/[̀-ͯ]/g, "")
      .replaceAll(/[^a-z0-9]+/g, "-"),
  );
}

/** Um bloco como o backend guarda: no `roteiro` e no `questionario` da entrevista. */
export interface BlocoDoRoteiro {
  titulo_bloco: string;
  perguntas: string[];
}

/** Os blocos da tela no formato do backend. Inverso de `blocosParaBlocks`. */
export function blocksParaRoteiro(blocks: QuestionnaireBlock[]): { blocos: BlocoDoRoteiro[] } {
  return {
    blocos: blocks.map((b) => ({
      titulo_bloco: b.label,
      perguntas: b.questions,
    })),
  };
}

/**
 * Os blocos que o backend aceita: com título e ao menos uma pergunta preenchida.
 * Um bloco recém-criado, ainda vazio, faria o backend recusar o questionário
 * inteiro, e não há o que reaproveitar nele.
 */
export function blocosCompletos(blocks: QuestionnaireBlock[]): BlocoDoRoteiro[] {
  return blocksParaRoteiro(blocks).blocos.filter(
    (b) => b.titulo_bloco.trim() && b.perguntas.some((p) => p.trim()),
  );
}

/**
 * Faz o parse do `roteiro` serializado (`{ blocos: [{ titulo_bloco, perguntas }] }`)
 * em `QuestionnaireBlock[]`, usando o mesmo mapeamento de `use-criar-questionario`.
 * Roteiro nulo/malformado/sem `blocos` → `[]` (degrada sem quebrar).
 */
function roteiroToBlocks(
  roteiro: string | null,
  scope: string,
): QuestionnaireBlock[] {
  if (!roteiro) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(roteiro);
  } catch {
    return [];
  }
  return blocosParaBlocks((parsed as { blocos?: unknown })?.blocos, scope);
}

/** Blocos do backend → `QuestionnaireBlock[]` no `scope` dado. Item malformado
    vira bloco vazio em vez de quebrar a tela. */
export function blocosParaBlocks(blocos: unknown, scope: string): QuestionnaireBlock[] {
  if (!Array.isArray(blocos)) return [];
  return blocos
    .filter(
      (b): b is { titulo_bloco?: string; perguntas?: unknown } =>
        typeof b === "object" && b !== null,
    )
    .map((b, i) => {
      const label = typeof b.titulo_bloco === "string" ? b.titulo_bloco : "";
      const questions = Array.isArray(b.perguntas)
        ? b.perguntas.filter((p): p is string => typeof p === "string")
        : [];
      return {
        id: `${scope}-${i}-${slugTitulo(label)}`,
        label,
        questions,
        scope,
      };
    });
}

/**
 * Monta um `ReviewState` a partir do detalhe da entrevista para abrir o wizard
 * `/quali/setup` pré-preenchido em modo edição:
 * - `dto.nome` → `name`
 * - `dto.roteiro` (estruturado) → `questionnaireBlocks` (vazio se nulo/inválido)
 * - `dto.grupo` → um `ReviewGroup` mínimo `{ id, label }` (best-effort; `[]` se ausente)
 * - `editingEntrevistaId = dto.id` (marca o modo edição)
 *
 * Campos obrigatórios de `ReviewState` recebem defaults seguros.
 */
export function hydrateReviewFromEntrevista(
  dto: EntrevistaDetalheDTO,
): ReviewState {
  const grupo = dto.grupo?.trim();
  const scope = grupo || "global";
  return {
    name: dto.nome,
    descricao: "",
    objetivos: dto.objetivo ?? "",
    participantes: dto.total_personas ?? 0,
    groups: grupo ? [{ id: grupo, label: grupo }] : [],
    questionnaireBlocks: roteiroToBlocks(dto.roteiro, scope),
    phase: "audience",
    editingEntrevistaId: dto.id,
  };
}

/**
 * Monta um `ReviewState` a partir do detalhe da entrevista para abrir a tela
 * de resultado em modo leitura:
 * - `phase: "interviews"` (em vez de `"audience"` do modo edição)
 * - `entrevistaId: dto.id` (usado pelo ReviewContext para buscar resultados)
 * - Sem `editingEntrevistaId` (não aciona o modo edição/PUT)
 */
export function hydrateReviewForResultados(
  dto: EntrevistaDetalheDTO,
): ReviewState {
  const grupo = dto.grupo?.trim();
  const scope = grupo || "global";
  return {
    name: dto.nome,
    descricao: "",
    objetivos: dto.objetivo ?? "",
    participantes: dto.total_personas ?? 0,
    groups: grupo ? [{ id: grupo, label: grupo }] : [],
    questionnaireBlocks: roteiroToBlocks(dto.roteiro, scope),
    phase: "interviews",
    entrevistaId: dto.id,
  };
}

/**
 * Shape agregado retornado por `GET /personas/entrevistas/{id}/resultados`
 * (após o reshape backend — feature research-resultados-reais). `sintese` e
 * `sintese_perguntas` ficam vazios até rodar `/sintetizar`.
 */
export interface ResultadosApi {
  nome: string;
  stats: { personas: number; blocos: number; perguntas: number; respostas: number };
  blocos: string[];
  sintese: Record<string, string>;
  sintese_perguntas: { bloco: string; pergunta: string; sintese: string }[];
  personas: {
    persona_id: string;
    nome: string;
    info: {
      genero?: string | null;
      idade?: number | null;
      ocupacao?: string | null;
      cidade?: string | null;
      escolaridade?: string | null;
      bairro?: string | null;
      classe?: string | null;
    };
    atributos_comportamentais?: { nome: string; valor: string }[];
    atributos_demograficos?: { nome: string; valor: string }[];
    atributos_firmograficos?: { nome: string; valor: string }[];
    respostas: { bloco: string; pergunta: string; resposta: string }[];
  }[];
  sintese_geral?: SinteseGeral;
  amostra?: Amostra;
  citacoes_por_bloco?: Record<string, { texto: string; persona_id: string }[]>;
}

/** Busca os resultados agregados de uma entrevista. */
export function fetchResultados(
  id: string,
  token: string | null,
  customerId?: string | null,
): Promise<ResultadosApi> {
  return apiFetch<ResultadosApi>(`/personas/entrevistas/${id}/resultados`, {
    token,
    headers: tenantHeaders(customerId),
  });
}

/**
 * Mapeia a resposta do backend para o `EntrevistaResultado` consumido pela
 * /research. Notas: `sintese_geral` é passado diretamente do backend (undefined
 * quando ainda não gerado); `subtitulo` de bloco não vem do backend; o texto de
 * cada bloco vem da síntese por bloco (`sintese[titulo]`) e as `citacoes` (pull-
 * quotes) vêm de `citacoes_por_bloco[titulo]` (vazio para entrevistas antigas).
 */
export function mapResultados(api: ResultadosApi): EntrevistaResultado {
  return {
    nome: api.nome,
    stats: api.stats,
    sintese_geral: api.sintese_geral,
    amostra: api.amostra,
    blocos: api.blocos.map((titulo) => ({
      titulo,
      subtitulo: "",
      texto: api.sintese?.[titulo] ?? "",
      citacoes: api.citacoes_por_bloco?.[titulo] ?? [],
    })),
    sintese: api.sintese ?? {},
    sintese_perguntas: api.sintese_perguntas ?? [],
    personas: api.personas.map((p) => ({
      persona_id: p.persona_id,
      nome: p.nome,
      info: {
        genero: p.info?.genero ?? "",
        idade: p.info?.idade ?? 0,
        ocupacao: p.info?.ocupacao ?? "",
        cidade: p.info?.cidade ?? "",
        escolaridade: p.info?.escolaridade ?? null,
        bairro: p.info?.bairro ?? null,
        classe: p.info?.classe ?? null,
      },
      atributos_comportamentais: p.atributos_comportamentais,
      atributos_demograficos: p.atributos_demograficos,
      atributos_firmograficos: p.atributos_firmograficos,
      respostas: p.respostas,
    })),
  };
}
