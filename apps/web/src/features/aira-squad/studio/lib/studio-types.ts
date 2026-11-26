/**
 * Contrato de dados do Estúdio — espelho tipado de `api-ai-squad/src/corpus/entities.py`.
 *
 * Estes tipos são O CONTRATO das futuras rotas autenticadas do painel
 * (`.tasks/estudio-squads/plano.md` §5 e §11): hoje são alimentados pela fixture
 * gerada do corpus real (`src/mocks/studio-corpus.json`, via
 * `scripts/gera_fixture_estudio.py`); quando a rota de escrita nascer, o mesmo shape
 * viaja pelo `apiFetch` — trocar a fonte não pode exigir mudar consumidor nenhum.
 *
 * ⚠️ Nada daqui pode vazar para os payloads de `/squad/catalog/*`: `context`,
 * `posture` e `persona` são server-side-only (`test_nao_vaza_llm.py`). O Estúdio
 * só fala com rotas autenticadas (futuras) ou com a fixture local.
 */

import type { Audience } from "@/lib/audience";

/** Situação de publicação do manifesto — ÚNICO mecanismo de rascunho (a gaveta
    `squads-inprogress/` não existe mais). `squads.status` da vitrine é projeção disto. */
/** Os cinco arquétipos do corpus, com o rótulo que a tela mostra. Vale para o
    AGENTE e para o PAPEL — o `archetype` do papel diz que tipo de agente cabe
    nele, e no corpus os dois usam o mesmo vocabulário.

    Desde 15/09 só o `AgentEditorView` (rota sem consumidor na UI) lê esta
    tabela: o crachá e a ficha do agente deixaram de mostrar o arquétipo
    (reunião técnica de 14/09), e o `AgentBadge` diz só "Stakeholder". */
export const ARCHETYPES: { value: string; label: string }[] = [
  { value: "expert", label: "Especialista" },
  { value: "thinking-lens", label: "Pensador" },
  { value: "evaluator", label: "Avaliador" },
  { value: "synthesizer", label: "Sintetizador" },
  { value: "stakeholder", label: "Stakeholder" },
];

export type Lifecycle = "draft" | "published";

/** Tipo do orquestrador — só o painel de decisões do compor lê isto por
    enquanto (não emite no YAML, não chega no motor): é rascunho local até
    virar campo de verdade do manifesto. */
export type OrchestratorType = "facilitador" | "orquestrador";

/** A cadeia de objetivo do PRD §4.1 — o contexto estratégico como estrutura:
    objetivo maior → decisão que a sessão apoia → o que precisa ser verdade ao
    final. O QUARTO elo ("o que esta fase produz") é da fase, não do time.

    Rascunho local, como o `OrchestratorType`: não sai no YAML. Duas razões, e as
    duas são de contrato — o manifesto do motor recusa chave desconhecida
    (`corpus/entities.py`, `extra="forbid"`), e a forma dos elos é decisão da N2
    (o B7 do `plano-absorcao-n2` fechou dois campos de contexto e deixou os elos
    de fora, de propósito). */
export interface ObjectiveChain {
  goal: string;
  decision: string;
  truth: string;
}

/** Os desvios que o orquestrador pode tomar sem perguntar, e o teto por
    sessão (ver `studio/plan/orchestrator-rights.ts`, que é quem lê e escreve
    isto). Rascunho local como a `ObjectiveChain`: não sai no YAML e o motor
    não lê — os quatro desvios pedem do runner coisas que ele ainda não faz,
    listadas em
    `docs/superpowers/specs/2026-09-04-plano-do-squad-o-que-o-motor-precisa.md`.
    SEM TELA desde 2026-09-10 (fim do dia): a auditoria de campos tirou o bloco
    do plano por não ter leitor. O tipo fica como contrato da volta. */
export type OrchestratorRightId = "deepen" | "redo" | "reorder" | "add-phase";

export interface OrchestratorRights {
  /** Os desvios ligados. Vazio = o orquestrador segue o plano à risca. */
  allowed: OrchestratorRightId[];
  /** Quantos desvios cabem numa sessão antes de ele parar e perguntar. */
  ceiling: number;
}

/** Anexo do briefing — só o NOME e o tamanho. O arquivo não sobe para lugar
    nenhum: no PRD, documento que entra vira peça de acervo por um caminho de
    quatro passos com promoção humana (§6.9, E13), e isto aqui é material de
    leitura da extração, não ingestão. SEM TELA desde 2026-09-10 (fim do dia):
    o `Anexar` do bloco 1 saiu porque nem o assistente lia a lista. O tipo fica
    para a extração, quando existir (spec de 2026-09-04, §5). */
export interface BriefingAttachment {
  name: string;
  size: number;
}

/** Quem escreveu a peça: `git` = ingerida do repositório; `panel` = gravada pelo
    painel. É a guarda que impede o deploy seguinte de apagar o que o painel gravar.
    NÃO confundir com linhagem de duplicação (`origin_id`), que não existe no banco. */
export type Origin = "git" | "panel";

/** O nível de raciocínio de quem roda uma peça: o que a tela oferece NO LUGAR do
    modelo (reunião técnica de 2026-09-14: "níveis simplificados na interface,
    ocultando os modelos específicos e controlando o custo no backend"). Quem
    traduz nível em modelo é o motor, por configuração do operador.

    Rascunho local, como o `OrchestratorType`: não sai no YAML e o motor não lê.
    As chaves que faltam (`elenco[].nivel`, `orquestrador.nivel`,
    `verificacao.nivel_do_juiz`) estão na spec
    `docs/superpowers/specs/2026-09-10-modelo-por-especialista.md`, seção de
    15/09. `null`/ausente = o nível da sessão. */
export type ReasoningLevel = "rapido" | "equilibrado" | "profundo";

export const REASONING_LEVELS: { value: ReasoningLevel; label: string }[] = [
  { value: "rapido", label: "Rápido" },
  { value: "equilibrado", label: "Equilibrado" },
  { value: "profundo", label: "Profundo" },
];

/** Verificação final do squad. `enabled` é TRI-ESTADO e a distinção é de contrato:
    `null` = o manifesto não tem bloco de verificação · `false` = tem, desligada ·
    `true` = tem, ligada. Achatar em boolean faz o export inventar um bloco que
    ninguém escreveu. */
export interface StudioQualityGate {
  enabled: boolean | null;
  rubric: string | null;
  grounding: boolean | null;
  /** O spec que o YAML declara (`verificacao.juiz`). Sem controle na tela desde
      15/09: continua no arquivo, e muda pela aba Code. */
  judgeModel: string | null;
  /** Rascunho local (ver `ReasoningLevel`). */
  judgeLevel?: ReasoningLevel | null;
  samples: number | null;
}

/** Quando a mensagem do roteiro é mandada: no gate de uma fase, ou com o entregável
    pronto (`chat_script[].momento` da versão do squad, `v4_0020`). */
export type MomentoDoRoteiro = "gate" | "entrega";

/** Uma linha do roteiro de chat (29/10): a mensagem que alguém manda no chat da sessão
    de referência e o que se espera da resposta. É a régua do chat, como a verificação
    final é a do entregável. */
export interface ChatScriptLine {
  /** Só da tela: a chave da linha na lista. Não vai ao corpus. */
  id: string;
  momento: MomentoDoRoteiro;
  /** Só no gate: o `phaseId` da fase em validação; `null` = qualquer gate. */
  fase: string | null;
  mensagem: string;
  esperado: string;
  /** `false` = proposta pela Flint, à espera do autor. Só as validadas vão ao PUT. */
  validada: boolean;
}

/** Um papel escalado no manifesto: qual agente ocupa qual papel da receita. */
export interface StudioSquadMember {
  role: string;
  agentSlug: string;
  dossierSlug: string | null;
  /** Motor DESTE especialista NESTE time (N2.2, P20) — spec `provider:model`.
      Na UI, escolhe-se por comportamento e custo, nunca por nome técnico: desde
      15/09 a mesa mostra o `level`, e o spec muda só pela aba Code.
      Opcional: fixtures de teste antigas não o declaram; a fixture real emite. */
  model?: string | null;
  /** Rascunho local (ver `ReasoningLevel`). */
  level?: ReasoningLevel | null;
  /** Sustentação diante da divergência (N2.3) — low|medium|high. Dormente:
      só fases `rounds` a lerão (Onda D). */
  sustain?: string | null;
  ordinal: number;
}

/** Manifesto de squad (`ManifestDoc`) — a identidade, o elenco e a condução. */
export interface StudioSquad {
  slug: string;
  name: string;
  /** A quem este RASCUNHO se destina (modelo C, `@/lib/audience`). Só do rascunho:
      a audiência de squad que já está no corpus é estado do BANCO e vive em
      `lib/use-squad-audience.ts`, deliberadamente fora da loja. Quem a preenche é
      "Duplicar para outro cliente"; ausente = Interno, só a MJV vê. */
  audience?: Audience | null;
  /** Slug ESTÁVEL da receita. Nunca substituir por id de snapshot: `KIND_BY_RECIPE`
      (readout.ts) chaveia por ele e renderizaria o readout errado retroativamente. */
  recipeSlug: string;
  description: string;
  language: string;
  orchestratorTitle: string;
  /** Rascunho local (ver `OrchestratorType`) — opcional de propósito: squads
      existentes e fixtures antigas não o declaram. */
  orchestratorType?: OrchestratorType | null;
  /** O MODELO do orquestrador neste squad — spec `provider:modelo`, a mesma
      gramática de `members[].model` e de `qualityGate.judgeModel`. Rascunho
      local (2026-09-10): não sai no YAML e não chega ao motor, porque a chave
      `orquestrador.motor` ainda não existe no `squad_parser` — ver
      `docs/superpowers/specs/2026-09-10-modelo-por-especialista.md` §2.
      `null`/ausente = o modelo da sessão, que é o que o orquestrador roda hoje. */
  orchestratorModel?: string | null;
  /** Rascunho local (ver `ReasoningLevel`): o seletor da linha do orquestrador
      desde 15/09, no lugar do `orchestratorModel`. */
  orchestratorLevel?: ReasoningLevel | null;
  lifecycle: Lifecycle;
  origin: Origin;
  synthesizerAgent: string | null;
  qualityGate: StudioQualityGate;
  context: string;
  /** Contexto ESTRATÉGICO (N2.7): aonde a sessão quer chegar — só o
      orquestrador o recebe no motor (não-vazamento pinado em teste lá). */
  contextStrategic?: string;
  /** A cadeia de objetivo (ver `ObjectiveChain`) — rascunho local. */
  objectiveChain?: ObjectiveChain;
  /** Os direitos do orquestrador (ver `OrchestratorRights`) — rascunho local.
      AUSENTE É NENHUM: squad sem o campo é squad cujo orquestrador segue o plano
      à risca. Não há default que ligue desvio por conta própria. */
  orchestratorRights?: OrchestratorRights;
  /** O briefing que abre a composição (PRD §6.5, terceiro caminho) e os anexos
      que ele leva. Rascunho local: a extração ainda não existe. */
  briefing?: string;
  briefingAttachments?: BriefingAttachment[];
  /** Estado de validação (N2.4, PRD §4.5): rascunho|ensaiado|em_uso|curado.
      Dormente — `lifecycle` continua o gate de START; "em uso" é derivável da
      contagem de sessões que o card já mostra. */
  validationState?: string | null;
  /** Âmbito e linhagem (N2.5, PRD §6.6). `originSlug`+`originRevision` são a
      LINHAGEM de duplicação — nada a ver com `origin: git|panel` (quem
      escreveu); ver mapa-vocabulario-convergencia.md §4.2. */
  scope?: string | null;
  owner?: string | null;
  originSlug?: string | null;
  originRevision?: string | null;
  /** O cliente dono desta CÓPIA (spec 2026-10-22 cópia do cliente). Ausente = do
      acervo. Na cópia, `originSlug` é o squad do acervo de onde ela nasceu e
      `originRevision` a assinatura dele naquele momento (`assinaturaDoSquad`). */
  doCliente?: string | null;
  posture: string[];
  /** Mapa caminho-de-campo → "por quê" (o conteúdo do RationaleHint). */
  rationale: Record<string, string>;
  members: StudioSquadMember[];
  /** Os componentes do entregável que o squad ESCOLHEU mostrar
      (`entregavel.modulos:` do squad.yaml, 07/09), entre os que o elenco
      alcança — ver `lib/modulos.ts`. Ausente ou vazio = não declarado: o layout
      da forma decide, como sempre decidiu. */
  deliverableModules?: string[];
  /** As ABAS do entregável que o squad possui (2026-09-10, noite): nome e
      quais componentes cada uma mostra, na ordem. Ausente = herdado da forma
      (o `layout.json` ao lado do `readout-*.html`, que a fixture traz em
      `layouts[template].abas`); a primeira edição copia a herança para cá,
      como `deliverableModules` já faz. Quem edita as abas reescreve as duas
      chaves juntas (`lib/deliverable-tabs.ts`): `deliverableModules` continua
      sendo a lista plana que o motor lê.

      Caminho para o backend (spec 2026-09-04 §9.3): `entregavel.abas:` no
      squad.yaml, ao lado de `entregavel.modulos:`. O motor NÃO lê abas — só
      a lista plana, para a ordem do exemplo da síntese
      (`v2/engine/deliverable.py:2844`); nome e agrupamento são da tela. A
      sala (`/canvas`) hoje monta as abas de `readout-modules/layouts.ts`
      pelo slug do processo (`KIND_BY_RECIPE`); quando o squad declarar as
      suas, ela lê daqui. */
  deliverableTabs?: StudioDeliverableTab[];
  /** O TEMPLATE do entregável que o squad usa (10/09, noite): `entregavel.template:`
      do squad.yaml, `Squad.deliverable_template` no motor, que é do SQUAD desde a
      N1 (PRD §4.1). `undefined` = a fixture ainda não o traz e vale o da receita
      (`recipe.readoutTemplate`, a leitura antiga); `null` = o squad declarou que
      não tem (sai em markdown). Leia por `lib/templates.ts::templateDoSquad`.
      Caminho para o backend: `gera_fixture_estudio.py` exportar o campo do squad
      e a rota de escrita gravar `entregavel.template`. */
  deliverableTemplate?: string | null;
  /** O NOME da estrutura do entregável (29/10): o que o autor deu à combinação de
      componentes deste squad, no topo da coluna Estrutura. Ausente ou `null` = o nome
      genérico do template (`lib/templates.ts::nomeDoTemplate`). Vai ao banco em
      `deliverable_layout.nome` (`lib/deliverable-tabs.ts::layoutParaOBanco`). */
  deliverableNome?: string | null;
  /** O CABEÇALHO da estrutura (29/10): o componente fixo do topo, copiado do template
      por "Usar neste squad" (`lib/templates.ts::usarTemplate`) e reescrito por toda
      edição (`gravarAbas`). Ausente ou `null` = o do `layout.json` do template, quando
      há. Declarado, a estrutura é do squad por inteiro e vai ao banco mesmo quando o
      front não conhece o template (`deliverable_layout.cabecalho`). */
  deliverableCabecalho?: string | null;
  /** O roteiro de chat (29/10, `squad_version.chat_script` no v4): a Flint propõe no
      bloco 5 a partir das fases, o autor valida linha a linha, e só as validadas vão ao
      PUT. Ausente ou vazio = sem roteiro. Helpers em `lib/roteiro-de-chat.ts`. */
  chatScript?: ChatScriptLine[];
  /** `leitura_padrao.web` (spec 2026-10-19 §10.4.1, 21/10): a fase NOVA deste squad
      nasce com "Buscar na web" ligado. É padrão para fase nova, não herança: a fase
      criada copia o valor para o `inject.web` dela e segue sozinha. Ausente e `null`
      são "não", e o Code só a escreve quando `true`. Só o front a guarda; o parser
      aceita a chave e o motor ainda não busca (🎯 no vault). */
  webByDefault?: boolean | null;
  /** `politica_de_fonte` (spec 2026-10-19 §10.4.1): o que vale para TODA fase deste
      squad que busca na web, quando a ferramenta existir. `domains` vazio é
      qualquer site. Ausente e `null` são "sem política". */
  sourcePolicy?: SquadSourcePolicy | null;
}

/** A política de fonte da busca na web do squad (`politica_de_fonte`). */
export interface SquadSourcePolicy {
  /** Hosts em que os agentes podem buscar (`dominios`), sem esquema nem caminho:
      `bcb.gov.br`, `anbima.com.br`. Vazio = qualquer site. */
  domains: string[];
  /** Cada afirmação tirada da web cita a URL no entregável (`citar_url`). */
  citeUrl: boolean;
}

/** Uma aba do entregável como o squad a declara. `modulos` aceita GRUPO
    (`string[]` dentro da lista: módulos do mesmo assunto que dividem o respiro
    menor, como no `layout.json`). */
export interface StudioDeliverableTab {
  value: string;
  label: string;
  modulos: (string | string[])[];
}

/** Papel declarado pela receita — é o que monta o formulário do elenco sozinho,
    sem hardcode (B4): a UI lê `archetype`/`hint`/`minCount`/`maxCount` daqui. */
export interface StudioRecipeRole {
  roleId: string;
  archetype: string;
  hint: string;
  minCount: number | null;
  maxCount: number | null;
  ordinal: number;
}

/** Grau de participação da pessoa na fase (os cinco graus do PRD §4.4).
    Desde a N2.8 o MOTOR honra o grau: ele decide a pausa e `hitl`+`gate`
    viram projeção de compatibilidade (grau declarado vence o par legado). */
export type Participation = "none" | "observe" | "gate" | "contribute" | "collaborate";

/** As 8 primitivas internas nas 6 famílias canônicas do PRD §4.1 (N2.9).
    Espelho de `v2/engine/models.PRIMITIVE_FAMILY` — a família é DERIVADA
    (`variant` já significa outra coisa: o modo da fase). Quando a UI expuser
    primitiva ao usuário, fala a família; o slug interno é endereço. */
export const PRIMITIVE_FAMILY: Record<string, string> = {
  "parallel-inquiry": "fanout",
  "parallel-diverge": "fanout",
  "anonymous-peer-review": "fanout",
  "frame-challenge": "fanout",
  synthesis: "converge",
  "converge-cluster": "converge",
  "converge-decision-matrix": "converge",
  "round-robin": "rounds",
};

const CANONICAS = new Set(["elicit", "fanout", "converge", "rounds", "pipeline", "consult"]);

export function primitiveFamily(slug: string): string {
  const s = (slug || "").trim().toLowerCase();
  if (CANONICAS.has(s)) return s;
  return PRIMITIVE_FAMILY[s] ?? "";
}

/** A primitiva da TRIAGEM: o orquestrador enquadra o desafio com você. */
export const PRIMITIVA_DA_TRIAGEM = "frame-challenge";

/** As primitivas que o motor resolve SÓ com o orquestrador, com ou sem
    participantes declarados (`runner._fase_de_orquestrador`, 2026-09-15).

    A família não diz isso, e é por isso que esta lista existe: a família é a
    INTENÇÃO da fase (o `mode` que vai no prompt), e a execução é outra conta.
    `frame-challenge` é `fanout` no mapa acima — o modo dele é abrir
    (`opening`/`inquiry`, `corpus/graph.py`) — e roda numa chamada só. Derivar
    "em paralelo" da família fazia a triagem estimar produção por participante
    e cobrar contrato de quem nunca responde. */
const SO_DO_ORQUESTRADOR: ReadonlySet<string> = new Set([PRIMITIVA_DA_TRIAGEM, "synthesis"]);

export function soDoOrquestrador(slug: string): boolean {
  return SO_DO_ORQUESTRADOR.has((slug || "").trim().toLowerCase());
}

/** A fase registra uma unidade POR participante? Só a `fanout` que de fato
    abre lentes: a triagem é `fanout` e quem escreve é o orquestrador. */
export function registraPorParticipante(slug: string): boolean {
  return primitiveFamily(slug) === "fanout" && !soDoOrquestrador(slug);
}

/** Sub-bloco `fields` do documento da fase: a forma da saída. */
export interface PhaseSpecFields {
  notes: Record<string, string>;
  example: unknown;
  perUnit: unknown;
  phaseLevel: unknown[];
  readoutBlock: unknown;
}

/** Sub-bloco `inject`: o material que entra no prompt da fase. */
export interface PhaseSpecInject {
  dossier: number | boolean | null;
  methods: number | boolean | null;
  record: number | boolean | null;
  direct: number | boolean | null;
  prior: unknown[];
  lens: unknown[] | boolean | null;
  /** `leitura.web` (spec 2026-10-19 §10.4 e §10.4.3): quem busca na web nesta
      fase. `true` = todos os participantes, busca livre (o interruptor do cartão);
      mapa = só estes, endereçados como `tasks` (o slug de quem senta), cada um com
      a sua `BuscaDoAgente`. Ausente e `null` são "não". No arquivo o mapa vira a
      lista `web: [slug, {slug: pergunta}, {slug: {pergunta, sites, qualquer_fonte}}]`
      (`yaml-phase-doc`, `corpus-files`). O motor carrega (`Phase.web_queries`) e
      ainda não busca (🎯 no vault). Helpers em `compose/sections/busca-na-web.ts`. */
  web?: true | Record<string, BuscaDoAgente> | null;
}

/** O que UMA pessoa busca na web numa fase (21/10). */
export interface BuscaDoAgente {
  /** A pergunta de busca; vazia = busca livre dentro da tarefa. */
  pergunta: string;
  /** Busca em qualquer fonte pública (o padrão, desde 21/10). */
  qualquerFonte: boolean;
  /** Os sites de pesquisa do squad (`sourcePolicy.domains`) que ela marcou, além de
      (ou no lugar de) qualquer fonte pública. Sem nenhum e sem `qualquerFonte`, ela
      não busca, e a entrada sai do mapa. */
  sites: string[];
}

/**
 * O documento da fase na forma de autoria — as chaves do `RecipePhaseDoc`
 * (`extra="forbid"` do lado do motor: chave nova aqui é uma linha de Python lá,
 * não uma migration). Formulário e vista de documento são DUAS VISTAS deste
 * mesmo objeto (pin 17 do wireframe).
 */
export interface PhaseSpec {
  name: string;
  primitive: string;
  variant: string | null;
  participants: string[];
  /** A tarefa DA FASE (N2.1, PRD §6.3: vale para quem estiver na mesa).
      `tasks[assento]` vira nuance opcional e vence quando declarada. */
  task?: string;
  tasks: Record<string, string>;
  rounds: string[];
  slots: Record<string, string>;
  gate: string | null;
  hitl: boolean;
  artifact: string | null;
  fields: PhaseSpecFields | null;
  inject: PhaseSpecInject | null;
  budget: number | null;
  units: number | object | null;
  unit: string | object | null;
  unitsFrom: string | null;
  consolidate: string | null;
  rationale: Record<string, string>;
  /** Opcional E anulável: a fixture emite `null` (fase sem grau), e o parse do
      Code devolve a chave sempre — o round-trip exige os dois lados iguais. */
  participation?: Participation | null;
  /** `pausa_obrigatoria` (23/09): a fase para mesmo com a sessão em Auto, como a
      confirmação de uma ação que não se desfaz. Só existe quando `true`: ausente é o
      default, o YAML não a escreve e o parse do Code não a devolve, para o round-trip
      fechar sem a chave nos dois lados. */
  gateRequired?: boolean;
  /** Quantos métodos do repertório de CADA agente entram na fase (MET-16, coluna
      `orch_phase_settings.inject_methods`): `null` = todos · `0` = nenhum · N ≥ 1 = até N.
      Não é o `inject.methods` do corpus (a `leitura.metodos` do arquivo da receita), que
      não tem coluna. Opcional porque só a ficha do banco o traz: ausente (fixture, Code,
      rascunho antigo) lê como `null` na tela, e o painel omite a chave — o servidor
      mantém o valor corrente (ver `studio-payload.ts`). */
  injectMethods?: number | null;
}

/** Uma fase da receita. `phaseId` NÃO é posicional: reordenar muda `ordinal`,
    nunca o id — `inject.prior`/`lens` referenciam ids e apontariam para a fase
    errada em silêncio. */
export interface StudioPhase {
  phaseId: string;
  ordinal: number;
  spec: PhaseSpec;
}

/** Receita (`RecipeDoc`) com papéis e fases resolvidos. */
export interface StudioRecipe {
  slug: string;
  name: string;
  /** O processo de onde esta cópia veio (`recipe_origin` no banco). Só a cópia
      própria de um squad tem: o processo do acervo não veio de ninguém. */
  origem?: string | null;
  backbone: string;
  readoutTemplate: string | null;
  roles: StudioRecipeRole[];
  phases: StudioPhase[];
}

/** Vínculo agente→método, com o "para quê" e os modos (Trava 3: a fonte disto é
    a tabela markdown na prosa do card; aqui chega já estruturado pelo parser). */
export interface StudioMethodBinding {
  methodSlug: string;
  purpose: string;
  modes: string[];
  ordinal: number;
}

/** Vínculo agente→dossiê (slices que ele pode abrir). */
export interface StudioDossierBinding {
  dossierSlug: string;
  files: string[];
  purpose: string;
  ordinal: number;
}

/** Agente do corpus (`AgentDoc` + bindings + tensões).
    ⚠️ `model` e `persona` nunca aparecem em superfície aberta; na UI o modelo é
    exibido de forma opaca ("definido pelo operador") — nunca listar providers. */
export interface StudioAgent {
  slug: string;
  name: string;
  archetype: string;
  description: string;
  model: string | null;
  persona: string;
  origin: Origin;
  tensions: string[];
  methodBindings: StudioMethodBinding[];
  dossierBindings: StudioDossierBinding[];
  /** A ilustração escolhida na biblioteca de avatares da ficha (16/09).
      Não é do card do corpus, é apresentação da vitrine (`crew.experts`): a
      loja a guarda porque a escrita do painel ainda não tem rota (Trava 1).
      Ausente, vale a da API, ou a resolvida pelo nome. */
  avatarUrl?: string;
  /** A lente do agente — `group_label` na v3, `group` no contrato HTTP.
   *
   * ⚠ **`string`, e não `ExpertGroup`** (TD-2). A vitrine tem uma união fechada de quatro
   * valores; a coluna do banco é texto livre, e curadoria não se engessa em quatro. União
   * fechada aqui significaria dado do banco que não compila. */
  group?: string;
  /** Os traços do crachá, autorados desde `b4d7f2e6c318`. Antes vinham da vitrine
      `crew.experts`, que é derivada e não tem posse nem versionamento. */
  traits?: string[];
  /** A cópia do cliente (23/10, a fase 2 da spec `2026-10-22-copia-do-cliente`): o
      tenant dono dela. Ausente ou `null` = agente do acervo. Nas telas do cliente ela
      toma o lugar da origem (`agentesNaVisaoDoCliente`); no acervo, não aparece. */
  doCliente?: string | null;
  /** O slug do agente do acervo de onde a cópia nasceu. */
  originSlug?: string | null;
}

export interface StudioMethod {
  slug: string;
  name: string;
  kind: string;
  modes: string[];
  description: string;
  /** Os componentes do entregável que o método sabe preencher (`gera:` do
      card, 07/09). Preenchido por `loadStudioCorpus` a partir de
      `modulos-corpus.json`; opcional porque fixtures de teste antigas não o
      declaram e o card sem `gera:` não gera nada. */
  generates?: string[];
  /** `validacao-humana:` do card (23/09): o método não fecha sem o usuário, e
      o Estúdio sugere a validação humana na fase em que alguém pode aplicá-lo
      (`lib/validacao-humana.ts`). Vem de `modulos-corpus.json`, como `generates`. */
  humanValidation?: { grau: "sugerida" | "obrigatoria"; motivo: string };
}

/* `size`, `updatedAt` e `origin` são opcionais porque a fixture do repositório não
   os tem: só a rota os mede. Quem lê o acervo da rota os recebe sempre. */
export interface StudioDossierSlice {
  slice: string;
  filename: string;
  ordinal: number;
  /** `octet_length(body)` — bytes, medidos pelo servidor. Antes era derivado no
      cliente (`TextEncoder().encode(body).length`), o que exigia ter o corpo em
      mãos só para escrever um número na linha. */
  size?: number;
  /** ISO da última versão publicada. Antes era `""`, e a ordenação "Mais
      recentes" da lista não ordenava nada. */
  updatedAt?: string;
  /** Texto integral do `.md` (sem frontmatter). **Preguiçoso**: a listagem do
      acervo não o traz, e `carregarCorpo` o busca quando o documento abre.

      A ausência é medida, não estética: no corpus de hoje os corpos somam
      238,3 KB contra 8,9 KB de metadado — 27× — e a busca da tela
      (`matchesKnowledgeSearch`) nunca olha o conteúdo. `size` ocupa o lugar
      dele no que a lista precisa mostrar. */
  body?: string;
  /** Fontes declaradas no frontmatter da slice. */
  sources: StudioFonte[];
  /** Descrição própria, escrita pelo curador. Ausente/`null` = a tela deriva das
      `sources`. */
  description?: string | null;
}

/**
 * Uma entrada de `sources`. Desde 21/09 o corpus aceita a forma estruturada
 * (`corpus.entities.Fonte`), e o gerador da fixture só volta a escrever a string
 * solta quando a fonte tem apenas `ref` — que é o caso de todo recorte de hoje.
 * As duas formas convivem, então quem exibe passa por `textoDaFonte`.
 */
export type StudioFonte =
  | string
  | {
      ref: string;
      localizador?: string;
      tipo?: string;
      data?: string;
      capturado_em?: string;
      evidencia_id?: string;
    };

/** A fonte como o leitor a vê. Espelha `Fonte.citacao()` do motor. */
export function textoDaFonte(fonte: StudioFonte): string {
  if (typeof fonte === "string") return fonte;
  return fonte.localizador ? `${fonte.ref} (${fonte.localizador})` : fonte.ref;
}

/**
 * Quem escreveu o dossiê.
 *
 * ⚠ Não é o `Origin` (`git | panel`) dos squads e agentes, e a diferença é do
 * SERVIDOR: lá `git` nomeia o repositório do corpus; aqui `files` nomeia a
 * ingestão de `crew_data/library/knowledge/dossiers/`, que é o discriminador
 * que a rota devolve (`created_by IS NULL`). Unificar os dois tipos obrigaria
 * a traduzir um dos dois vocabulários na fronteira — e a tradução é o lugar
 * onde o significado se perde.
 */
export type DossierOrigin = "files" | "panel";

export interface StudioDossier {
  slug: string;
  name: string;
  description: string;
  /** `files` = ingerido do repositório, read-only na tela · `panel` = escrito
      no Estúdio. É o que decide se a linha tem menu de ações — o prefixo do id
      (`corpus:`) só diz como o id foi MONTADO. */
  origin?: DossierOrigin;
  /** ISO da última versão publicada do dossiê (não das slices). */
  updatedAt?: string;
  slices: StudioDossierSlice[];
}

/** Achado da validação de composição (`corpus.conformidade.Achado`).
    `fieldPath` é a âncora do "Ir para o campo" (pin 22). */
export interface Achado {
  severity: "error" | "warning";
  origin: string;
  fieldPath: string;
  message: string;
}

/** Resultado da validação. `blocked` é decisão do SERVIDOR quando a rota real
    existir — o espelho client (studio-validate) é UX, nunca a autoridade. */
export interface Resultado {
  blocked: boolean;
  achados: Achado[];
}

/** Uma revisão congelada do corpus (`crew_corpus_revisions`). O hash é endereço
    interno — a UI mostra data e contagens, nunca o hash cru. */
export interface StudioRevision {
  corpusHash: string;
  createdAt: string;
  fileCount: number;
  note?: string;
  sessionsCount?: number;
}

/** O corpus inteiro como a fixture o serializa (`studio-corpus.json`). */
export interface StudioCorpus {
  _generated: {
    command: string;
    corpusHash: string;
    counts: Record<string, number>;
  };
  squads: StudioSquad[];
  recipes: StudioRecipe[];
  agents: StudioAgent[];
  methods: StudioMethod[];
  dossiers: StudioDossier[];
}
