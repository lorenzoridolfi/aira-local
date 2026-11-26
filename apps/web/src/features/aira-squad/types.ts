/**
 * Squads — tipos do modo de orquestração de especialistas.
 *
 * Modelo navegável (espelha o explorer):
 *   Expert → Habilidades (skills modulares) → arquivos raiz + subpastas
 *   (Ativos, Referências, Script) com os anexos que compõem a habilidade.
 *
 * Arquitetura v2 (.tasks/aira-squad/14): a habilidade É o modelo de
 * entregável do expert; o time relaciona membros às habilidades que cada
 * um usa nele e o lead carrega um grau de hierarquia (leadTitle).
 */

import type { Message } from "@/features/workspaces/types";
import type { SquadGate } from "./lib/squad-engine";

/** Subpasta de anexos dentro de uma habilidade. */
export interface SkillFolder {
  name: string;
  files: string[];
}

/** Chave de ícone — mapeada para lucide nos componentes (mock não carrega JSX).
    Bloco 1: chaves originais do catálogo de design.
    Bloco 2: chaves temáticas da fornada de inovação (lucide equivalentes). */
export type SkillIconKey =
  // ── Catálogo de design (originais) ──
  | "checklist"
  | "critique"
  | "ideation"
  | "interview"
  | "empathy"
  | "synthesis"
  | "brainstorm"
  | "hmw"
  | "priority"
  | "wireframe"
  | "prototype"
  | "concept"
  | "metrics"
  | "usability"
  | "analysis"
  // ── Fornada inovação (temáticos) ──
  | "facilitation"
  | "session"
  | "climate"
  | "observation"
  | "behavior"
  | "purchase"
  | "expertise"
  | "validation"
  | "application"
  | "alignment"
  | "stakeholders"
  | "scenarios"
  | "context"
  | "capture"
  | "organize"
  | "lateral"
  | "question"
  | "vision"
  | "scoring"
  | "leadership"
  | "risk"
  | "competitive"
  | "market"
  | "finance"
  | "commercial"
  | "initiative"
  | "portfolio"
  | "discovery"
  | "systems"
  | "patterns"
  | "provocation"
  | "reframe"
  | "feasibility"
  | "implementation"
  | "convergence"
  | "interdependence"
  | "retail"
  | "pressure"
  | "tech"
  | "roadmap"
  | "compliance"
  | "production"
  | "optimization";

export interface ExpertSkill {
  id: string;
  name: string;
  description: string;
  icon: SkillIconKey;
  /** Aproveita personas sintéticas / quali simulada da Flint (🟣 no catálogo). */
  airaNative?: boolean;
  /** Arquivos na raiz da habilidade (ex.: Habilidade.md). */
  files: string[];
  folders: SkillFolder[];
}

/** Tons disponíveis para o círculo de fundo do avatar (paleta Tailwind). */
export type ExpertTone = "blue" | "violet" | "teal" | "amber" | "indigo" | "rose";

/** Categoria/área do expert no catálogo (agrupa por natureza do trabalho).
 *  Campo de categoria adicionado a pedido do designer (fornada inovação).
 *
 *  ⚠ Era a união fechada `"Design" | "Pesquisa" | "Estratégia" | "Execução"`, e deixou de
 *  ser quando o grupo passou a ser AUTORADO no banco (`expert_version.group_label`,
 *  migration `b4d7f2e6c318`). Coluna de texto livre com união fechada aqui significaria
 *  dado do banco que não compila. Constranger a coluna aos quatro valores foi a
 *  alternativa descartada: engessa a curadoria. Ver TD-2 de `studio-agentes-sem-mock`.
 *
 *  Os quatro continuam sendo os valores de fato do catálogo — quem escreve um grupo novo
 *  está criando categoria, não corrigindo um erro de digitação. */
export type ExpertGroup = string;

/** Papel do agente na receita ideation-workshop (fiel a engine/session-recipes). */
export type RecipeRole =
  | "researcher"
  | "strategist"
  | "provocateur"
  | "executor"
  | "critic"
  | "synthesizer";

/** Arquétipo do agente na biblioteca do motor (library/agents). */
export type AgentArchetype = "expert" | "thinking-lens" | "evaluator" | "synthesizer" | "stakeholder";

/** Variante do agente no catálogo — eixo ortogonal à área (`group`):
    "expert" executa o trabalho e gera entregáveis; "stakeholder" representa
    uma parte interessada a consultar/satisfazer (cliente, fornecedor,
    regulador, parceiro…). Separa as abas Especialistas | Stakeholders da
    biblioteca de Agentes. Ausente = "expert" (agentes antigos / criados pelo
    usuário).

    ⚠️ Os VALORES são o contrato de `GET /squad/v1/catalog/profiles` (campo `kind`
    em `catalog_profiles.py`) e por isso não ganharam o prefixo `agent-` do
    vocabulário do produto — quem o carrega é `AgentsTab`, que é só da UI. */
export type AgentKind = "expert" | "stakeholder";

/** Âmbito da peça no acervo (PRD §6.6): de onde ela vem. O §6.9 exige que
    apareça "em qualquer lugar onde um componente apareça". */
export type ExpertScope = "library" | "shared" | "own";

/** Estado de validação (PRD §4.5) — sobe um degrau de cada vez, e "em uso"
    carrega a contagem de sessões reais. */
export type ExpertValidationState = "draft" | "rehearsed" | "in-use" | "curated";

/** Aba do overview de Agentes: o recorte inteiro (`agent-all`, 12/09), as
    variantes de `AgentKind` e as personas sintéticas (grupos referenciados de
    /personas). Rótulos, ordem e a tradução para `AgentKind` vivem em
    library/library-nav.ts. */
export type AgentsTab =
  | "agent-all"
  | "agent-expert"
  | "agent-stakeholder"
  | "agent-persona"
  /* O arquivo do Squad Studio (15/10); a biblioteca não o mostra. */
  | "agent-archived";

/** Aba do overview de Squads: o recorte inteiro mais uma situação por aba.
    Rótulos, ordem e a tradução para `Lifecycle` vivem em
    library/library-nav.ts.

    ⚠️ Mesmo motivo do prefixo em `AgentsTab`: "published"/"draft" são os
    valores do corpus (`lifecycle` no manifesto), e o eixo da UI tem uma aba a
    mais — "todas" não é situação nenhuma. Os dois conjuntos não são o mesmo,
    então não compartilham grafia. */
/** A aba do cliente (`squad-client`, 23/09) saiu em 20/10: com um cliente escolhido no
    Squad Studio, Todas, Ativas e Rascunhos já são os squads DELE. */
export type SquadsTab =
  | "squad-all"
  | "squad-published"
  | "squad-draft"
  /** Só no Squad Studio: o arquivo, com Restaurar e Excluir. */
  | "squad-archived";

export interface Expert {
  id: string;
  /** Nome = a expertise (sem nome próprio — ver .tasks/aira-squad/05). */
  name: string;
  role: string;
  description: string;
  traits: string[];
  /** Variante no catálogo (aba Experts vs Stakeholders). Ausente = "expert". */
  kind?: AgentKind;
  /** Área/categoria do expert. Opcional: experts antigos não têm. */
  group?: ExpertGroup;
  /** Papel na receita (squad). Ausente nos experts antigos / no orquestrador. */
  recipeRole?: RecipeRole;
  /** Arquétipo da biblioteca do motor. Ausente no orquestrador. */
  archetype?: AgentArchetype;
  /* ── Os três atributos do §6.9 ("o acervo mostra o que se sabe sobre cada
     peça"). @mock enquanto o dado não chega: `scope` e `validation_state`
     nascem DORMENTES nos dois lados (`corpus/entities.py:425,431` e
     `studio/lib/studio-types.ts:91`), e a rota de catálogo não os serializa.
     Ausentes = o card não desenha o chip, que é o certo enquanto for mentira. */
  /** @mock De onde a peça vem (§6.6). */
  scope?: ExpertScope;
  /** @mock Quanto se pode confiar nela (§4.5). */
  validationState?: ExpertValidationState;
  /** @mock Sessões reais que ela sustentou — só diz algo em `in-use`. */
  sessionCount?: number;
  /** @mock Última atualização, ISO (§6.9: "quando foi atualizado"). */
  updatedAt?: string;
  /** Ilustração oficial do expert (webp em public/). Sem ela, o avatar
      cai no DiceBear — caso dos experts criados pelo usuário. */
  avatarUrl?: string;
  /** Docs da base de conhecimento vinculados (ids de KnowledgeDoc — mock). */
  knowledgeIds?: string[];
  /** Parâmetros do avatar DiceBear (generateAvatar) — fallback. */
  sexo: "Feminino" | "Masculino";
  idade: number;
  tone: ExpertTone;
  skills: ExpertSkill[];
}

/** Participação de um expert num time: quais das suas habilidades (modelos
    de entregável) ele usa neste time — pode ser um subconjunto. */
export interface SquadMember {
  expertId: string;
  /** Habilidades do expert habilitadas neste time (ids de ExpertSkill). */
  skillIds: string[];
}

/** Categoria temática do squad — dirige as tabs da vitrine da biblioteca
    (espelha as tabs de Agentes). Rótulos e ordem em library/library-nav.ts. */
export type SquadCategory =
  | "innovation"
  | "risk"
  | "credit"
  | "customer"
  | "operations";

export interface ExpertSquad {
  id: string;
  name: string;
  mission: string;
  /** Disponibilidade na feira: "live" = plugado no motor e escolhível na triagem
      (default quando ausente); "preview" = mock de vitrine comercial na
      biblioteca (selo "Em breve", fora da triagem/menu "/"). */
  status?: "live" | "preview";
  /** Categoria temática — agrupa a vitrine em tabs. Ausente = "innovation". */
  category?: SquadCategory;
  /** Lead/supervisor: escopa, delega e faz a síntese final (single-threaded). */
  leadId: string;
  /** Grau de hierarquia do lead neste time (ex.: "Research lead",
      "Product manager") — exibido no lugar do genérico "Lead". */
  leadTitle: string;
  /** Membros na ordem de exibição, cada um com as habilidades que usa aqui. */
  members: SquadMember[];
  /** Docs da base de conhecimento vinculados (ids de KnowledgeDoc — mock). */
  knowledgeIds?: string[];
  /** O resultado que este time entrega: a forma declarada e os componentes que ela
      compõe. Ausente = a fonte não sabe (o JSON da vitrine e o catálogo do seed não
      carregam entregável) — a ficha simplesmente não desenha a seção. */
  deliverable?: SquadDeliverable;
  /** O processo, uma entrada por fase, na ordem. Ausente pelo mesmo motivo. */
  phases?: SquadPhaseSummary[];
  /** Termos que o orquestrador procura no prompt durante a triagem. */
  keywords: string[];
}

/** O entregável de um time, como a ficha o mostra.

    `form` é o basename do template (`readout-opportunity-committee`) — a mesma chave
    que `readout-modules/` usa para achar o layout, e é assim que a ficha resolve o
    rótulo de cada componente sem pedir nada a mais ao motor. Vazio = o time cai no
    markdown. `modules` é o que o manifesto escolhe em `entregavel.modulos`; vazio =
    o time não declara escolha, e a forma inteira vale. */
export interface SquadDeliverable {
  form: string;
  modules: SquadDeliverableModule[];
}

/** Um componente do entregável: a identidade e o nome que a tela mostra.

    O nome vem do corpus (`modulo.yaml: nome`) e não do registro de render do front:
    ler o registro aqui arrastaria a camada de gráficos inteira para o chunk da
    biblioteca só para exibir uma string. Fonte sem o nome cai no slug. */
export interface SquadDeliverableModule {
  slug: string;
  name: string;
}

/** Uma fase no resumo do processo: o rótulo e a forma de interação, nada do corpo
    dela (o que a fase pede ao modelo não sai do motor por rota sem auth). */
export interface SquadPhaseSummary {
  id: string;
  name: string;
  primitive: string;
}

/** Sessão registrada no histórico da biblioteca (tab Atividades). */
export interface HubDelivery {
  id: string;
  /** Nome da sessão (title do item) — sem formato de arquivo. */
  name: string;
  /** Expert dono do modelo de entregável usado na sessão. */
  expertId: string;
  /** Habilidade (modelo de entregável) que gerou a entrega. */
  skillId: string;
  /** Time responsável. */
  squadId: string;
  /** Data da entrega (ISO yyyy-mm-dd). */
  date: string;
  /** Chips de entregável da entrega. */
  artifacts: string[];
  /** Sessão gravada que a entrega abre na sala (entregável e arquivos das
      fases), no lugar do canvas montado do catálogo. */
  sessionId?: string;
  /** Cliente dono da sessão: com um cliente escolhido no seletor, a entrega só
      aparece para ele. Sem o campo, a entrega é de todos. */
  tenantId?: string;
  /** Nome do squad para quando ele não está em catálogo nenhum (squad de
      cliente, fora da vitrine e do mock). */
  squadName?: string;
  /** Momento da sessão (ISO com hora), para o card dizer "ontem às 16:42" como
      o card de sessão. Sem o campo vale `date`. */
  createdAt?: string;
}

/** Estágio do canvas: vazio/sugestão → time em ação → entregável no canvas.
    A triagem acontece antes, em /canvas/triage (.tasks/aira-squad/13). */
export type HubStage = "idle" | "working" | "delivered";

/** Como a sessão terminou, ou por que a sala deixou de acompanhá-la: `done` é a
    entrega; `error` e `interrupted` são o `ended` do motor sem entregável (o segundo
    é o Interromper); `disconnected` é o stream caído com a sessão possivelmente viva
    no servidor. null enquanto roda ou antes de começar. É o que fecha o composer e
    põe a ação certa na timeline (ver `lib/chat-composer.ts`). */
export type SessionOutcome = "done" | "error" | "interrupted" | "disconnected" | null;

/** A ação que a timeline oferece depois de um desfecho: reabrir o stream da mesma
    sessão, rodar de novo pelo `/rerun`, ou abrir a triagem com o mesmo desafio. */
export type ChatAction = "reconnect" | "rerun" | "new-session";

/** Aba do canvas do hub: o arquivo final da entrega ou os arquivos de
    processo gerados pelos experts na sessão. */
export type HubTab = "deliverable" | "files";

/** Item da timeline do chat do hub: mensagem comum, gate HITL (pendente vira
    registro ao aprovar) ou o recibo da entrega (linhas de artefato ao concluir).
    O gate NÃO carrega o doc em validação — ele é focado no canvas ao lado. */
import type { SquadChatEscolhaContexto, SquadChatProposta } from "./lib/squad-engine";

export type HubChatItem =
  | { kind: "message"; message: Message }
  | { kind: "gate"; id: string; gate: SquadGate; status: "pending" | "approved"; note?: string }
  | { kind: "delivery"; id: string; title: string }
  /** O contexto dos anexos que o squad usa junto com o desafio (SDC-03): a cópia fixa
      gravada na criação da sessão, só leitura. */
  | { kind: "context"; content: string }
  /** A proposta de refazer que o chat devolveu depois da entrega (CHT-04): só o
      `Confirmar` cria a versão nova; confirmada, vira registro. */
  | {
      kind: "proposal";
      id: string;
      proposta: SquadChatProposta;
      status: "pending" | "confirmed";
      versao?: number;
    }
  /** O card de escolha de um contexto novo com a sessão em curso (pausar-sessao, CTX-04):
      o estado (`pendente`/`escolhido`/`expirado`) e a escolha vivem no `contexto`; `aviso`
      é o texto do card expirado quando a escolha deu 409 (CTX-14). */
  | { kind: "context-choice"; id: string; contexto: SquadChatEscolhaContexto; aviso?: string };

/** Status visual de um agente (AgentStatusIndicator). */
export type AgentStatus = "idle" | "loading" | "processing" | "done" | "error";

/** Estágio da triagem pré-hub em /canvas/triage: validação do entendimento →
    seleção do time (requisição ao backend) → revisão do time sugerido →
    preparação (criação da sessão) → handoff para o canvas.

    `matching` e `finalizing` correspondem a UMA requisição real em voo cada; não
    existe mais estágio movido a timer (a antiga `analyzing` era só narração e
    concluía sozinha em 900ms, antes de qualquer trabalho existir). */
export type TriageStage =
  | "idle"
  | "checkpoint"
  | "matching"
  | "review"
  | "finalizing"
  | "done"
  | "error";

/** Plano confirmado na triagem — handoff via router state para o CanvasView.
    Os entregáveis não entram no plano: o sistema decide. O time gera 1
    entregável final (consolidado pelo lead) e cada habilidade dos experts
    ativos gera um .md de processo que acumula no raciocínio. */
export interface TriagePlan {
  squadId: string;
  /** Slug da receita/time no motor, resolvido na triagem. Vai íntegro no
      POST /squad/sessions — o canvas NÃO reresolve nem assume um default: sem
      slug não há execução (o time da tela tem de ser o time que roda). */
  engineSlug: string;
  /** Experts ativos na tarefa (sempre inclui o lead do time). */
  expertIds: string[];
}

/** Entregável resolvido de uma tarefa: a habilidade (modelo) + o expert dono. */
export interface DeliveryItem {
  expert: Expert;
  skill: ExpertSkill;
}

/** Oferta proativa do orquestrador (mock): proatividade de oferta, nunca
    de execução — o usuário aceita ou dispensa. */
export interface HubSuggestion {
  squadId: string;
  message: string;
}

/** Seleção no explorer de Agentes: time, expert (agente),
    habilidade (doc estilo skill), anexo (preview do artefato), arquivo de uma
    persona sintética (perfil-completo.md do grupo) ou uma persona individual
    (perfil dela renderizado inline). */
export type ExplorerSelection =
  | { kind: "squad"; squadId: string }
  | { kind: "expert"; expertId: string }
  | { kind: "skill"; expertId: string; skillId: string }
  | {
      kind: "artifact";
      expertId: string;
      skillId: string;
      /** null = arquivo na raiz da habilidade (ex.: Habilidade.md). */
      folder: string | null;
      file: string;
    }
  /** Um dossiê do repertório do agente. `docId` é o id do `KnowledgeDoc` —
      o mesmo endereço da seção Dossiês, para o preview ser o de lá. */
  | { kind: "dossier"; expertId: string; docId: string }
  /** O arquivo de perfil consolidado de um grupo de personas. Superfície dos
      exploradores `Experts*`, que seguem no app ao lado dos `Agents*`. */
  | { kind: "persona-file"; personaGroupId: string; file: string }
  /** Uma persona. O grupo entra no endereço porque a mesma pessoa pode estar
      em dois grupos (`persona_ids`), e o card diz de qual ela veio. */
  | { kind: "persona-user"; personaGroupId: string; userId: string }
  /** O orquestrador do squad aberto (Squad Studio, 20/10). Um só por squad, e
      sem id: não é agente do acervo, é o título do squad. */
  | { kind: "orchestrator" };

/** Largura da coluna do chat — compartilhada entre o painel e a div
    esquerda do header (alinhamento sem divider). */
export const HUB_CHAT_WIDTH = "w-[470px]";

/** A mesma largura como deslocamento: é onde o véu do gate começa quando a
    coluna do chat está aberta (`CanvasShell`). Os três literais têm de bater,
    porque o Tailwind só gera a classe que lê inteira no código. */
export const HUB_CHAT_OFFSET = { left: "left-[470px]", right: "right-[470px]" } as const;

/* ── Vocabulário anterior, ainda vivo ──────────────────────────────────────
   O Estúdio renomeou "Perfis" para "Agentes" e `ProfileKind` virou `AgentKind`.
   O rename não chegou aos componentes `Experts*` nem ao `LibraryView` deste
   app, que continuam no ar; enquanto isso, os dois nomes apontam para o mesmo
   tipo. Some junto com os `Experts*`, quando a unificação acontecer. */

/** @deprecated Use `AgentKind`. */
export type ProfileKind = AgentKind;

/** @deprecated Use `AgentsTab`. Aba do overview de Perfis: os papéis de Expert
    (`ProfileKind`) + as personas sintéticas. */
export type ProfilesTab = ProfileKind | "persona";
