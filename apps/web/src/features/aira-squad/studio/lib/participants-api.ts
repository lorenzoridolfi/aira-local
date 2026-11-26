/**
 * Contrato de `GET /squad/v1/participants`: agentes e personas numa lista só, recortada pelo
 * escopo de quem chama. Espelho, campo a campo, de `RespostaDosParticipantes` em
 * `apps/api-ai-squad/src/v3/schemas.py`.
 *
 * Tipos, caminhos e a montagem da query. Quem chama é o `use-studio-participants`, por
 * `apiFetch` (base URL, `Authorization`, CSRF e renovação no 401), página a página
 * (`.specs/features/api-ai-squad-v4-participants/pagination.md`).
 *
 * O escopo vem do header, não da query: sem `x-customer-id`, o mjv-admin recebe todos os
 * tenants; com ele, só o do cliente (agentes compartilhados + os do cliente + as personas do
 * cliente). Ver `.specs/features/squad-studio-participants/context.md` (D-3).
 *
 * ⚠ Não declare aqui `model`, `persona` (o system prompt) nem `dados`. A rota não os devolve,
 * e o front não deve conhecê-los. Mesma advertência de `agents-api.ts`.
 */

export const PARTICIPANTES = "/squad/v1/participants";

/** Os grupos de persona do MESMO escopo da lista (mesma regra do `x-customer-id`), sem
    paginação. É o que alimenta a barra de grupos da sub-aba Personas: a lista é paginada,
    então os grupos não podem sair das pessoas que já carregaram. */
export const GRUPOS_DE_PARTICIPANTES = "/squad/v1/participants/groups";

/** Tamanho da página que o Estúdio pede (o default da rota também é 30; o máximo, 100). */
export const PAGINA_DE_PARTICIPANTES = 30;

/** O filtro `?kind=`. Outro valor é 422. */
export type TipoDeParticipante = "agent" | "persona";

/** O filtro `?agent_class=`. Só agentes: `stakeholder` é `archetype='stakeholder'`, `expert`
    é todo o resto. Exclui personas; junto com `kind=persona` é 422. */
export type ClasseDoAgente = "expert" | "stakeholder";

/**
 * A query de `GET /squad/v1/participants`. Tudo opcional. `group_id` só filtra personas e,
 * junto com `kind=agent` ou `agent_class`, é 422. `cursor` é o `next_cursor` opaco da página
 * anterior. `q` vazio é "sem filtro".
 */
export interface ConsultaDosParticipantes {
  kind?: TipoDeParticipante;
  agent_class?: ClasseDoAgente;
  group_id?: string;
  q?: string;
  limit?: number;
  cursor?: string;
}

/** O grupo do card. Para agente, `id` é sempre `null` e só o `label` existe (o
    `group_label` da versão). Para persona, é o `grupos_persona` inteiro. */
export interface GrupoDoParticipanteV3 {
  id: string | null;
  label: string;
  description: string | null;
}

interface ParticipanteBaseV3 {
  /** `agent:<id>` ou `persona:<uuid>`: único na lista inteira, serve de `key`. */
  ref: string;
  name: string;
  description: string | null;
  avatar_url: string | null;
  group: GrupoDoParticipanteV3 | null;
  /** Agente: os `traits`. Persona: derivadas da demografia (idade, profissão, cidade). */
  tags: string[];
  /** `null` é o acervo compartilhado; só agente pode vir assim. */
  tenant_id: string | null;
}

export interface ParticipanteAgenteV3 extends ParticipanteBaseV3 {
  kind: "agent";
  slug: string;
  archetype: string;
}

export interface DemografiaV3 {
  idade: number | null;
  genero: string | null;
  profissao: string | null;
  cidade: string | null;
}

export interface ParticipantePersonaV3 extends ParticipanteBaseV3 {
  kind: "persona";
  /** O id da persona no schema `personas`. O perfil completo sai de
      `/personas/grupos/{group.id}/personas` (DV-1 do design). */
  id: string;
  demographics: DemografiaV3;
}

/** Discriminado por `kind`: estreite com `p.kind === "agent"` antes de ler `slug`. */
export type ParticipanteV3 = ParticipanteAgenteV3 | ParticipantePersonaV3;

/** Com envelope, ao contrário de `/squad/v1/agents`, que devolve o array nu.
    Ordem estável: alfabética por nome, agentes e personas intercalados (desempate pela
    referência), e cada página continua o alfabeto da anterior. */
export interface RespostaDosParticipantesV3 {
  items: ParticipanteV3[];
  /** Opaco: o `cursor` da próxima página. `null` = acabou. */
  next_cursor: string | null;
}

/** Um item de `GET /squad/v1/participants/groups`. `count` = personas do grupo no escopo. */
export interface GrupoDePersonasV3 {
  id: string;
  label: string;
  description: string | null;
  count: number;
}

/** Ordenada por nome, sem paginação. */
export interface RespostaDosGruposV3 {
  items: GrupoDePersonasV3[];
}

/** A URL de uma página da lista. Campo vazio não entra na query (e `q` só com texto). */
export function urlDosParticipantes(consulta: ConsultaDosParticipantes): string {
  const params = new URLSearchParams();
  for (const [campo, valor] of Object.entries(consulta)) {
    const texto = typeof valor === "string" ? valor.trim() : valor;
    if (texto !== undefined && texto !== null && texto !== "") params.set(campo, String(texto));
  }
  const query = params.toString();
  return query ? `${PARTICIPANTES}?${query}` : PARTICIPANTES;
}
