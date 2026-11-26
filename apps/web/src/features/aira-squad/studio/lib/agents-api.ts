/**
 * Cliente das seis rotas de agente da v3 (`/squad/v1/agents`), o acervo COMPARTILHADO do
 * `ai_crew`.
 *
 * Molde estrutural: `dossiers-api.ts`. Mesmo transporte — tudo por `apiFetch`, que resolve
 * a base URL, anexa `Authorization: Bearer`, cuida do CSRF e refaz o pedido no 401 depois
 * de renovar. `fetch` cru perderia as quatro coisas.
 *
 * ⚠ **Este módulo é transporte, e só.** Nada aqui toca o store: quem despacha é o
 * `use-studio-agents`, DEPOIS de a rota responder. A separação é o que garante que uma
 * escrita recusada não deixe a tela mostrando o que o banco não tem.
 *
 * ⚠ Não declare aqui campo de provider, modelo ou endpoint. O front NUNCA deve conhecer a
 * LLM que roda no backend — a mesma advertência que abre `studio-api.ts`.
 */

import { ApiError, apiFetch } from "@/lib/api";

import type { Bloqueador } from "./dossiers-api";

/* Reexportado para quem consome ESTE cliente não precisar importar do vizinho: o TIPO é
   compartilhado de propósito — a tela desenha o mesmo diálogo de bloqueio para as duas
   famílias — e o parser também (ver `bloqueadoresDe`). */
export type { Bloqueador };

const ACERVO = "/squad/v1/agents";

function caminhoDo(slug: string): string {
  return `${ACERVO}/${encodeURIComponent(slug)}`;
}

/* ── O que a rota devolve ─────────────────────────────────────────────────── */

/** Os cinco do `CHECK` de `expert_version.archetype`. `Arquetipo` em `v3/schemas.py`. */
export type ArquetipoV3 =
  | "expert"
  | "thinking-lens"
  | "stakeholder"
  | "evaluator"
  | "synthesizer";

/** Um agente na LISTAGEM. Traz o crachá — avatar, grupo e traços — para o card não
    precisar de uma chamada por agente. **Sem `persona`**: o crachá é público, o system
    prompt não (P-3). */
export interface AgentResumoV3 {
  slug: string;
  name: string;
  description: string | null;
  version: number;
  status: string;
  /** ISO. */
  updated_at: string;
  archetype: string;
  avatar_url: string | null;
  /** ⚠ No fio é `group`, não `group_label`: a coluna se chama `group_label` porque `GROUP`
      é reservada no SQL, e só o alias atravessa (`AgentResumo.group_label`). */
  group: string | null;
  traits: string[];
}

export interface MetodoDoAgenteV3 {
  method_slug: string;
  purpose?: string | null;
  modes?: string[];
  ordinal: number;
}

export interface FatiaDoAgenteV3 {
  filename: string;
  purpose?: string | null;
}

export interface DossieDoAgenteV3 {
  dossier_slug: string;
  slices?: FatiaDoAgenteV3[];
}

/**
 * O agente como a rota o ACEITA — `AgentCorpo` de `v3/schemas.py`, campo a campo.
 *
 * ⚠ O corpo é `extra="forbid"`: chave desconhecida é 422, não silêncio. E o `PUT` é
 * substituição TOTAL — omitir um campo é dizer "vazio", não "não mexa" (F-2). É por isso
 * que quem monta este objeto parte da ficha crua lida do servidor, e não de um literal;
 * ver `agent-ficha-v3.ts`.
 */
export interface AgentCorpoV3 {
  slug: string;
  name: string;
  archetype: ArquetipoV3;
  description?: string | null;
  persona?: string | null;
  tensions?: string[];
  uses_methods?: boolean;
  uses_dossiers?: boolean;
  uses_datasets?: boolean;
  default_knowledge?: string[];
  avatar_url?: string | null;
  group?: string | null;
  traits?: string[];
  methods?: MetodoDoAgenteV3[];
  dossiers?: DossieDoAgenteV3[];
}

/** O que o `GET /{slug}` devolve: o corpo mais os quatro metadados da versão. */
export interface AgentFichaV3 extends AgentCorpoV3 {
  version: number;
  status: string;
  updated_at: string;
  published_at: string | null;
}

/** O que o servidor devolve depois de gravar. */
export interface RespostaDaGravacao {
  slug: string;
  version: number;
  /** `draft` | `published`. */
  status: string;
  /** `criar_identidade` | `nova_versao` | `publicar_rascunho` | `inalterado`. */
  acao: string;
}

/* ── As duas leituras ─────────────────────────────────────────────────────── */

/** A v3 devolve o ARRAY nu, sem envelope — `response_model=list[resumo_model]`. O `?? []`
    é contra corpo vazio, não contra uma chave que nunca existiu. */
export async function listarAgentes(token: string | null = null): Promise<AgentResumoV3[]> {
  const corpo = await apiFetch<AgentResumoV3[]>(ACERVO, { token });
  return corpo ?? [];
}

export function lerAgente(
  slug: string,
  token: string | null = null
): Promise<AgentFichaV3> {
  return apiFetch<AgentFichaV3>(caminhoDo(slug), { token });
}

/* ── As quatro escritas ───────────────────────────────────────────────────── */

export function criarAgente(
  corpo: AgentCorpoV3,
  token: string | null = null
): Promise<RespostaDaGravacao> {
  return apiFetch<RespostaDaGravacao>(ACERVO, {
    method: "POST",
    token,
    body: JSON.stringify(corpo),
  });
}

/** ⚠ O `slug` do corpo precisa bater com o do caminho — a rota responde 422 quando
    diferem, porque renomear NÃO é atualizar: o slug é a identidade que as arestas dos
    outros apontam por nome. */
export function salvarAgente(
  slug: string,
  corpo: AgentCorpoV3,
  token: string | null = null
): Promise<RespostaDaGravacao> {
  return apiFetch<RespostaDaGravacao>(caminhoDo(slug), {
    method: "PUT",
    token,
    body: JSON.stringify(corpo),
  });
}

/** Arquiva — **não apaga**. Recusa com 409 quando um squad ativo referencia o agente. */
export function arquivarAgente(slug: string, token: string | null = null): Promise<void> {
  return apiFetch<void>(caminhoDo(slug), { method: "DELETE", token });
}

/** Devolve a ficha do restaurado, e não `void`: é a saída do 409 de slug arquivado, e
    quem chama precisa do conteúdo para mostrar o que voltou. */
export function restaurarAgente(
  slug: string,
  token: string | null = null
): Promise<AgentFichaV3> {
  return apiFetch<AgentFichaV3>(`${caminhoDo(slug)}/restore`, { method: "POST", token });
}

/* ── Falha → frase ────────────────────────────────────────────────────────── */

/**
 * O corpo do erro, quando ele é JSON.
 *
 * ⚠ **`ApiError` carrega só `status` e `message`** (`lib/api.ts`), e `message` é o TEXTO
 * cru da resposta. Não há campo de corpo para ler, então tudo que se decide pelo corpo
 * sai daqui — de um parse do próprio `message`. Feio e deliberado: `lib/api.ts` é
 * fronteira 🟡, e alargar o `ApiError` para esta tela mexeria no transporte de todo o app.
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

/** O item de `referenciado_por` como a v3 o escreve — `Referencia` de `v3/schemas.py`. */
interface ReferenciaV3 {
  entidade: string;
  slug: string;
  name: string;
}

/**
 * Quem impede o arquivamento, nomeado.
 *
 * O parser ÚNICO do 409 de uso da v1 (`referenciado_por[].entidade`): agentes, métodos e,
 * desde 06/10, dossiês (`/squad/v1/dossiers`) o reexportam. Até então o dossiê tinha
 * parser próprio para o `bloqueadores[].tipo` da rota antiga do Estúdio (F-4).
 *
 * A saída normaliza `entidade` → `tipo` para a tela reusar o mesmo diálogo de bloqueio sem
 * saber de qual família veio a recusa.
 *
 * Lista vazia quando o erro não é o 409 de uso — quem chama não precisa saber o status
 * para decidir se mostra a lista.
 */
export function bloqueadoresDe(e: unknown): Bloqueador[] {
  if (!(e instanceof ApiError) || e.status !== 409) return [];
  const lista = corpoDoErro(e)?.referenciado_por;
  if (!Array.isArray(lista)) return [];
  return (lista as ReferenciaV3[]).map((r) => ({
    tipo: r.entidade,
    slug: r.slug,
    name: r.name,
  }));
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
 * ⚠ **O 409 tem QUATRO causas aqui**, e cada uma pede uma AÇÃO diferente de quem está na
 * tela: desfazer um vínculo (em uso), restaurar (o slug existe, arquivado), escolher outro
 * nome (o slug está tomado) ou recarregar (outra gravação ganhou a corrida). Um "conflito,
 * tente de novo" para as quatro mandaria a pessoa repetir o gesto recusado.
 *
 * Elas se distinguem pelo CORPO, nesta ordem: `referenciado_por` presente é uso; o resto
 * sai do `detail` que `escrita.py` escreve. A ordem importa — `SlugArquivado` também diz
 * "já existe", e testar `ARQUIVADO` primeiro é o que evita mandar a pessoa renomear quando
 * a saída é restaurar.
 *
 * Molde: `erroDoDossie` de `dossiers-api.ts`.
 */
export function erroDoAgente(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 409) {
      const bloqueadores = bloqueadoresDe(e);
      if (bloqueadores.length) return fraseDeUso(bloqueadores.map((b) => b.name));
      const detalhe = detalheDo(e);
      if (detalhe.includes("ARQUIVADO")) {
        return "Já existe um agente arquivado com este identificador. Restaure-o em vez de criar outro.";
      }
      if (detalhe.includes("outra gravação")) {
        return "Outra edição deste agente foi salva antes. Recarregue e tente de novo.";
      }
      return "Já existe um agente com este identificador. Escolha outro nome.";
    }
    if (e.status === 422) {
      return "Há algo incompleto — confira os campos antes de salvar.";
    }
    if (e.status === 404) return "Este agente não existe mais. Recarregue a lista.";
    if (e.status === 401 || e.status === 403) {
      return "Você não tem permissão para editar o acervo de agentes.";
    }
    if (e.status >= 500) return "O serviço de agentes está indisponível no momento.";
  }
  return "Não foi possível salvar o agente.";
}
