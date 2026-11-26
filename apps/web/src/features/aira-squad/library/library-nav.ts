import { Zap, History, LibraryBig } from "lucide-react";
import { Astroid } from "@/components/icons/astroid";
import type { AgentKind, AgentsTab, Expert, SquadCategory, SquadsTab } from "../types";
/* Só o tipo: `persona-profile` importa o mock das personas, e este módulo é
   carregado junto do aside. */
import type { PersonaMember } from "../lib/persona-profile";
import type { Lifecycle } from "../studio/lib/studio-types";

/**
 * Seções da biblioteca do Squads — fonte única de id/label/ícone/rota.
 *
 * As seções vivem no LibraryAside e navegam por segmento de rota. Os paths
 * abaixo são exatamente os registrados no App.tsx: apontar para outra coisa faz
 * o item cair no catch-all e devolver o usuário para "/".
 *
 * O id da última seção é `activity` e o segmento é `sessions` — a divergência
 * é histórica (rename activity→sessions só na URL) e está coberta por teste.
 */
export type LibraryTab = "squads" | "profiles" | "knowledge" | "activity";

/** Uma seção da biblioteca. Tipo nomeado porque o `LibraryAside` aceita uma
    sublista (o perfil demo-febraban não lista Sessões) e precisa declará-la. */
export interface LibraryTabDef {
  id: LibraryTab;
  label: string;
  icon: typeof Astroid;
  path: string;
}

export const LIBRARY_TABS: LibraryTabDef[] = [
  { id: "squads", label: "Squads", icon: Astroid, path: "/canvas/library/squads" },
  { id: "profiles", label: "Perfis", icon: Zap, path: "/canvas/library/profiles" },
  // Base de conhecimento — docs que alimentam agentes e tasks (RAG mock-first).
  { id: "knowledge", label: "Conhecimento", icon: LibraryBig, path: "/canvas/library/knowledge" },
  { id: "activity", label: "Sessões", icon: History, path: "/canvas/library/sessions" },
];

/**
 * Categorias temáticas das squads. Todo squad carrega uma `category` (mock:
 * aira-squad-mock-data.ts); a ausente cai na primeira ("innovation"). A vitrine
 * não filtra mais por categoria — o que resta aqui alimenta o badge do
 * SquadCard.
 */
export const SQUAD_CATEGORIES: Array<{ id: SquadCategory; label: string }> = [
  { id: "innovation", label: "Inovação" },
  { id: "risk", label: "Risco & compliance" },
  { id: "credit", label: "Crédito" },
  { id: "customer", label: "Cliente" },
  { id: "operations", label: "Operações" },
];

/** Categoria de um squad, com fallback para a primeira tab. */
export function squadCategoryOf(category: SquadCategory | undefined): SquadCategory {
  return category ?? SQUAD_CATEGORIES[0].id;
}

/** Rótulo da categoria de um squad (mesmo fallback do squadCategoryOf) —
    badge dos cards da vitrine, espelhando as tabs. */
export function squadCategoryLabel(category: SquadCategory | undefined): string {
  const id = squadCategoryOf(category);
  return SQUAD_CATEGORIES.find((c) => c.id === id)?.label ?? "";
}

/**
 * Seção ativa a partir do pathname. `null` = home: a rota-base
 * (/canvas/library) mostra o LibraryOverview, não a seção Squads — que tem
 * segmento próprio. Pathname que não casa nenhuma seção também cai na home.
 */
export function libraryTabFromPathname(pathname: string): LibraryTab | null {
  return LIBRARY_TABS.find((tab) => tab.path === pathname)?.id ?? null;
}

/** Rota-base da biblioteca (home, LibraryOverview). */
export const LIBRARY_HOME = "/canvas/library";

/**
 * Rotas que renderizam o `LibraryView` com uma lista: a home e as quatro seções. Não
 * casa o detalhe de sessão nem o editor de agente, que moram sob o mesmo prefixo mas
 * são outras telas. O `SquadCatalogProvider` usa isto para não repetir a leitura de
 * squads que o `LibraryView` já faz (spec `library-loading-requisicao-unica`, LLR-05).
 */
export function isLibraryListPath(pathname: string): boolean {
  return pathname === LIBRARY_HOME || libraryTabFromPathname(pathname) !== null;
}


/* ── Abas das seções, trazidas com o Estúdio ───────────────────────────────
   As seções da biblioteca (LIBRARY_TABS, acima) seguem as do app; o que entra
   aqui são as abas DENTRO de Agentes e de Squads, que o compor do Estúdio e os
   exploradores `Agents*` consomem. */

/**
 * Abas da seção Agentes — fonte única de id/rótulo/ordem.
 *
 * Tudo aqui é agente; a aba diz a VARIANTE. Por isso os ids carregam o prefixo
 * `agent-`: é o vocabulário do produto, e mantê-lo separado do `kind` que viaja
 * na API (`"expert"`/`"stakeholder"`, contrato de `GET /squad/v1/catalog/profiles`)
 * evita que um rename de rótulo vire quebra de contrato. A tradução entre os
 * dois é `agentKindOfTab`, e é o único lugar que sabe das duas grafias.
 *
 * "Todos" inclui as personas, porque persona também é variante de agente, e um
 * "Todos" que escondesse uma das abas ao lado leria como defeito.
 */
export const AGENT_TABS: Array<{ id: AgentsTab; label: string }> = [
  { id: "agent-all", label: "Todos" },
  { id: "agent-expert", label: "Especialistas" },
  { id: "agent-stakeholder", label: "Stakeholders" },
  { id: "agent-persona", label: "Personas" },
];

/** A aba do arquivo de agentes, depois de Personas. Fora de `AGENT_TABS` porque é só do
    Squad Studio, como `SQUAD_ARCHIVED_TAB`. */
export const AGENT_ARCHIVED_TAB: { id: AgentsTab; label: string } = {
  id: "agent-archived",
  label: "Arquivados",
};

/** Aba padrão da seção Agentes — o recorte inteiro, como em Squads. */
export const DEFAULT_AGENT_TAB: AgentsTab = "agent-all";

/**
 * Abas da seção Squads — a situação do manifesto como eixo de navegação.
 *
 * Plural em tudo porque a aba nomeia um CONJUNTO de squads, não a situação de
 * um: o badge do card continua "Ativa"/"Rascunho", no singular, porque ali é a
 * situação daquele squad.
 */
export const SQUAD_TABS: Array<{ id: SquadsTab; label: string }> = [
  { id: "squad-all", label: "Todas" },
  { id: "squad-published", label: "Ativas" },
  { id: "squad-draft", label: "Rascunhos" },
];

/** A aba do arquivo, depois de Rascunhos. Fora de `SQUAD_TABS` porque é só do Squad
    Studio: a biblioteca não arquiva nem restaura. */
export const SQUAD_ARCHIVED_TAB: { id: SquadsTab; label: string } = {
  id: "squad-archived",
  label: "Arquivados",
};

/** Aba padrão da seção Squads — o recorte inteiro, sem filtro de situação. */
export const DEFAULT_SQUAD_TAB: SquadsTab = "squad-all";

/**
 * `lifecycle` que a aba lista. `null` em "Todas": ela não recorta por situação,
 * e é o mesmo contrato do `agentKindOfTab` para o "Todos" de Agentes.
 *
 * `Lifecycle` entra como `import type` de propósito: o tipo é do Estúdio (chunk
 * lazy) e este módulo é carregado junto do aside. Só o tipo cruza, e ele some
 * na compilação.
 */
export function squadLifecycleOfTab(tab: SquadsTab): Lifecycle | null {
  if (tab === "squad-published") return "published";
  if (tab === "squad-draft") return "draft";
  return null;
}

/**
 * `kind` do agente que a aba recorta. `null` em "Todos", que não recorta, e na
 * aba de personas, que não lista agentes do catálogo e sim as personas de
 * /personas, que não têm `kind`. Por ser ambíguo, ninguém decide com ele se a
 * aba lista agentes: para isso há `agentsOfTab` e `agentKindToCreate`.
 */
export function agentKindOfTab(tab: AgentsTab): AgentKind | null {
  if (tab === "agent-expert") return "expert";
  if (tab === "agent-stakeholder") return "stakeholder";
  return null;
}

/** Os agentes do catálogo que a aba lista. Agente sem `kind` conta como
    "expert" (default). */
export function agentsOfTab(experts: Expert[], tab: AgentsTab): Expert[] {
  if (tab === "agent-persona") return [];
  const kind = agentKindOfTab(tab);
  return kind ? experts.filter((e) => (e.kind ?? "expert") === kind) : experts;
}

/** As personas que a aba lista: as de /personas em "Todos" e em Personas,
    nenhuma nas variantes do catálogo. */
export function personasOfTab(personas: PersonaMember[], tab: AgentsTab): PersonaMember[] {
  return tab === "agent-all" || tab === "agent-persona" ? personas : [];
}

/** O `kind` que o "+ Criar" da aba cria. `null` na de personas, que nasce em
    /personas; "Todos" cria agente, como Especialistas. */
export function agentKindToCreate(tab: AgentsTab): AgentKind | null {
  if (tab === "agent-persona" || tab === "agent-archived") return null;
  return tab === "agent-stakeholder" ? "stakeholder" : "expert";
}

/** Um item da lista de participantes da aba: agente do catálogo OU persona, já na
    ordem em que a tela mostra. `key` é o id estável do item (o do agente, ou o par
    grupo/pessoa da persona) e serve de `key` do React. */
export type ParticipanteDaAba =
  | { kind: "agent"; key: string; nome: string; expert: Expert }
  | { kind: "persona"; key: string; nome: string; persona: PersonaMember };

/* A ordem linguística do pt-BR, sem caixa nem acento ("álvaro" = "Alvaro") e com
   números pelo valor ("Agente 2" antes de "Agente 10"). É o mais perto, no cliente,
   do `lower(name)` sob a collation do banco que pagina a lista: o que chega numa
   página seguinte cai no fim, não no meio do que já está na tela. */
const ORDEM_DE_NOME = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

/**
 * Os participantes que a aba lista, agentes e personas INTERCALADOS em ordem
 * alfabética de nome (06/10). Até então "Todos" mostrava todos os agentes e depois
 * todas as personas; a lista é um índice por nome, e quem procura "Mariana" não
 * sabe nem precisa saber se ela é persona ou agente.
 *
 * Empate de nome desempata pela `key`, para a ordem não depender da de chegada.
 * As abas de uma variante só (Especialistas, Stakeholders, Personas) passam pela
 * mesma regra, com um dos lados vazio.
 *
 * `fixoId` é o agente que fica no TOPO, fora da ordem: o rascunho que acabou de ser
 * criado ("Novo agente"), cujo nome ainda não é nome — ordená-lo o esconderia no "N"
 * enquanto a ficha dele está aberta.
 *
 * Dono único da ordem: a galeria e a coluna da lista leem daqui.
 */
export function participantesDaAba(
  experts: Expert[],
  personas: PersonaMember[],
  tab: AgentsTab,
  fixoId?: string | null,
): ParticipanteDaAba[] {
  const itens: ParticipanteDaAba[] = [
    ...agentsOfTab(experts, tab).map(
      (expert): ParticipanteDaAba => ({ kind: "agent", key: expert.id, nome: expert.name ?? "", expert }),
    ),
    ...personasOfTab(personas, tab).map(
      (persona): ParticipanteDaAba => ({
        kind: "persona",
        key: `${persona.group.id}/${persona.user.id}`,
        nome: persona.user.nome ?? "",
        persona,
      }),
    ),
  ];
  const fixo = fixoId ? itens.find((i) => i.kind === "agent" && i.key === fixoId) : undefined;
  const resto = itens
    .filter((i) => i !== fixo)
    .sort((a, b) => ORDEM_DE_NOME.compare(a.nome, b.nome) || compararChave(a.key, b.key));
  return fixo ? [fixo, ...resto] : resto;
}

/* Desempate determinístico por código, não por idioma: duas chaves distintas nunca
   empatam aqui. */
function compararChave(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
