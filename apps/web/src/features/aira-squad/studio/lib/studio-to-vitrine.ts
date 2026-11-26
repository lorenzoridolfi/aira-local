import { avatarSrcByName } from "../../lib/expert-avatar";
import type { Expert, ExpertSkill, ExpertSquad, ExpertTone } from "../../types";
import { loadModulosCorpus } from "./modulos";
import type { StudioAgent, StudioRecipe, StudioSquad } from "./studio-types";

/**
 * O seam entre o corpus (autor) e a vitrine (card).
 *
 * A prateleira é UMA só: `/canvas/library/squads` serve o cliente a partir do
 * catálogo aberto e o autor a partir do corpus. O `SquadCard` não ganha tipo
 * novo por causa disso — quem se adapta é o corpus, aqui, numa função pura.
 *
 * Por que os dois feeds não colapsam agora: `/squad/catalog/*` é publicado pelo
 * ALB SEM auth e não pode carregar `context`/`posture`/`persona` (pinado em
 * `test_nao_vaza_llm.py`). A rota funde; o fetch não. Quando a Trava 4 fechar
 * (motor v2 lendo o corpus do banco), o feed do cliente também deriva daqui e
 * sobra um — e aí `ENGINE_BY_SQUAD_ID` (json-library-squads.ts), a tabela de
 * junção escrita à mão, morre junto.
 */

const TONES: ExpertTone[] = ["blue", "violet", "teal", "amber", "indigo", "rose"];

/** Hash estável por ponto de código — mesma forma da `hashString` da
    LibraryView (wraparound de 32 bits com sinal, intencional). Serve só para
    escolher tom/sexo/idade do avatar de fallback: precisa ser DETERMINÍSTICO
    (o mesmo agente não pode trocar de cara entre renders), não criptográfico. */
function hashSlug(text: string): number {
  let h = 0;
  for (const ch of text) h = Math.imul(Math.imul(h, 31) + ch.codePointAt(0)!, 1);
  return Math.abs(h);
}

/** O que o `Expert` precisa saber de um método para desenhar o repertório: só o nome e a
    descrição. É o formato do catálogo do seletor (`AgentMethodOption`), e é de
    propósito menos do que `StudioMethod` — quem chama não deveria precisar da fixture. */
export interface MetodoNomeado {
  slug: string;
  name: string;
  description: string;
}

/**
 * Agente do acervo → expert da vitrine, o suficiente para o card resolver membro,
 * ilustração e repertório.
 *
 * A ilustração sai de `avatarSrcByName`, o MESMO caminho que o readout do motor usa para
 * casar membro↔ilustração pelo nome canônico. Sem match, o card cai no DiceBear —
 * exatamente o que ele já faz com expert criado pelo usuário. Nada de avatar inventado
 * por slug.
 *
 * `catalogo` traduz os vínculos do repertório em `skills` com nome legível. Sem ele o
 * repertório sai VAZIO, que era a única saída enquanto o catálogo de métodos vinha da
 * fixture. Quem monta a aba do Estúdio passa o catálogo da v3.
 */
export function studioAgentToExpert(
  agent: StudioAgent,
  catalogo?: readonly MetodoNomeado[],
): Expert {
  const h = hashSlug(agent.slug);
  return {
    id: agent.slug,
    name: agent.name,
    role: agent.description,
    description: agent.description,
    /* O crachá vem do BANCO e só dele. Desde `b4d7f2e6c318` grupo e traços são colunas
       de `expert_version`; até então o que havia era uma tabela por NOME derivada de
       `MOCK_EXPERTS_ALL`, que só cobria os agentes da vitrine — nenhum agente criado pelo
       painel estava nela, e para esses o badge saía vazio de qualquer jeito. Sem crachá
       gravado o badge cai no ícone sozinho, nunca num rótulo adivinhado. */
    traits: agent.traits ?? [],
    archetype: agent.archetype as Expert["archetype"],
    /* O grupo do banco é texto livre; a vitrine desta branch ainda o tipa como os
       quatro valores do catálogo. */
    group: agent.group as Expert["group"],
    /* Mesma regra do motor (`catalog_profiles._to_expert_dict`): stakeholder é o
       arquétipo, todo o resto é expert. O `facet` não decide mais isto — ele errava por
       omissão em todo agente que a tabela por nome não cobre. */
    kind: agent.archetype === "stakeholder" ? "stakeholder" : "expert",
    avatarUrl: agent.avatarUrl ?? avatarSrcByName(agent.name) ?? undefined,
    /* DERIVAÇÃO DETERMINÍSTICA, não dado mockado (TD-6). `sexo`, `idade` e `tone` só
       alimentam o avatar DiceBear de quem não tem ilustração gravada: o `Expert` da
       vitrine exige os três, e o corpus não tem coluna para nenhum deles. Sai do hash do
       slug porque o mesmo agente não pode trocar de cara entre renders — não porque
       alguém inventou uma pessoa. Quando houver coluna, é daqui que ela entra. */
    sexo: h % 2 === 0 ? "Feminino" : "Masculino",
    idade: 30 + (h % 25),
    tone: TONES[h % TONES.length],
    skills: repertorio(agent, catalogo),
  };
}

/** Os vínculos de método na ordem em que a ficha os mostra. O `purpose` do vínculo vence
    a descrição do card: ele diz por que ESTE agente usa aquele método. O ícone cai no
    `analysis`, que é o padrão do motor (`_ICONE_PADRAO`) — o mapa real vive lá. */
function repertorio(agent: StudioAgent, catalogo?: readonly MetodoNomeado[]): ExpertSkill[] {
  if (!catalogo) return [];
  const porSlug = new Map(catalogo.map((m) => [m.slug, m]));
  return [...agent.methodBindings]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((b) => {
      const metodo = porSlug.get(b.methodSlug);
      return {
        id: b.methodSlug,
        name: metodo?.name ?? b.methodSlug,
        description: b.purpose || metodo?.description || "",
        icon: "analysis",
        files: [],
        folders: [],
      };
    });
}

export function studioAgentsToExperts(
  agents: StudioAgent[],
  catalogo?: readonly MetodoNomeado[],
): Expert[] {
  /* Arrow explícita, e não `map(studioAgentToExpert)`: o `map` passa o ÍNDICE no segundo
     argumento, que aqui é o catálogo — cada agente receberia um número no lugar da lista
     de métodos. */
  return agents.map((a) => studioAgentToExpert(a, catalogo));
}

/**
 * O pool que a ficha do squad usa para resolver membro, avatar e repertório: os
 * agentes que a API serve (`/squad/catalog/profiles`), completados por quem só
 * existe na loja (o agente que o painel criou).
 *
 * A API vence porque é quem tem o repertório legível: `skills` com o nome do
 * método e o ícone do motor. A loja só sabe o slug do vínculo, e o nome que ela
 * guarda vem da fixture (igual ao slug) até a aba Métodos despachar
 * `methods/loaded`; montar a ficha só com ela mostrava `brainstorming`,
 * `target-group`, ou "Métodos" vazio quando o catálogo nem era passado.
 *
 * A exceção é quem o painel editou ou criou (`origin: "panel"`): aí o que a loja
 * gravou vai por cima do que a API serviu (`comAutoriaDoCorpus`), senão salvar a
 * ficha no Studio não chegava à mesa da ficha do squad, à biblioteca nem ao diálogo
 * que o card da mesa abre.
 */
export function expertsParaFicha(
  daApi: readonly Expert[],
  daLoja: readonly StudioAgent[],
  methods: readonly MetodoNomeado[],
): Expert[] {
  const porId = new Map<string, Expert>();
  for (const e of studioAgentsToExperts([...daLoja], methods)) porId.set(e.id, e);
  for (const e of daApi) porId.set(e.id, e);
  const editados = new Map(daLoja.filter((a) => a.origin === "panel").map((a) => [a.slug, a]));
  for (const [slug, agente] of editados) {
    const base = porId.get(slug);
    if (base) porId.set(slug, comAutoriaDoCorpus(base, agente, methods));
  }
  return [...porId.values()];
}

/**
 * O expert que a API serviu, com o que a ficha do compor gravou no corpus por
 * cima — nome, descrição, tipo e repertório.
 *
 * Existe porque as duas metades da aba Agentes vêm de fontes diferentes: a
 * LISTA é `GET /squad/library/agents` (`useCorpusAgents`), e a ESCRITA é o
 * reducer do estúdio, que não tem rota (Trava 1). Sem costurar as duas, salvar
 * a ficha era um gesto sem eco: o `agent/update` acontecia, e o card ao lado
 * continuava mostrando o nome antigo, porque ele nunca leu a loja.
 *
 * Só se aplica a quem foi de fato editado nesta sessão — o chamador guarda os
 * slugs. Sobrepor sempre trocaria a resposta da API pela fixture em TODOS os
 * agentes, e as duas podem estar em revisões diferentes do corpus: seria a loja
 * mentindo sobre o que o motor serve.
 *
 * `kind` é recalculado do arquétipo pela mesma regra do motor
 * (`catalog_profiles._to_expert_dict`): stakeholder é o arquétipo, todo o resto
 * é expert. E o ícone do método sai do que a API já mandou para aquele slug —
 * o mapa `METHOD_ICONS` vive no motor, e um método recém-cadastrado cai no
 * `analysis`, que é o fallback de lá (`_ICONE_PADRAO`).
 */
export function comAutoriaDoCorpus(
  expert: Expert,
  agent: StudioAgent,
  /* Só nome e descrição por slug: o `StudioMethod` da loja serve, e o catálogo
     nomeado da ficha também. */
  methods: readonly MetodoNomeado[],
): Expert {
  const metodoPorSlug = new Map(methods.map((m) => [m.slug, m]));
  const iconePorSlug = new Map(expert.skills.map((s) => [s.id, s.icon]));
  return {
    ...expert,
    name: agent.name,
    description: agent.description,
    /* O avatar escolhido na ficha (16/09) vence o da API; sem escolha, fica
       o que a API serviu. */
    avatarUrl: agent.avatarUrl ?? expert.avatarUrl,
    archetype: agent.archetype as Expert["archetype"],
    kind: agent.archetype === "stakeholder" ? "stakeholder" : "expert",
    skills: [...agent.methodBindings]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((b): ExpertSkill => {
        const metodo = metodoPorSlug.get(b.methodSlug);
        return {
          id: b.methodSlug,
          name: metodo?.name ?? b.methodSlug,
          description: b.purpose || metodo?.description || "",
          icon: iconePorSlug.get(b.methodSlug) ?? "analysis",
          files: [],
          folders: [],
        };
      }),
  };
}

/**
 * Manifesto do corpus → squad da vitrine.
 *
 * `leadId` = o agente que sintetiza (`synthesizerAgent`), com o primeiro membro
 * por `ordinal` como reserva. NÃO é o orquestrador: o orquestrador é um TÍTULO
 * (`orchestratorTitle`), não um agente do elenco — dar a coroa a ele exigiria
 * inventar um id que o manifesto não tem.
 *
 * ⚠️ A contagem de membros aqui é a do MANIFESTO (6 no comitê), e não a da
 * vitrine (7). A vitrine conta o orquestrador de propósito — decisão de produto
 * registrada na spec `squads-do-json-na-biblioteca`. Na prateleira do AUTOR a
 * verdade tem de ser o documento que ele edita: se o card dissesse 7 e o elenco
 * do compor mostrasse 6, o número estaria mentindo sobre o que ele vai abrir.
 */
export function studioSquadToExpertSquad(
  squad: StudioSquad,
  recipe?: StudioRecipe | null,
  agents: readonly StudioAgent[] = [],
): ExpertSquad {
  const members = [...squad.members].sort((a, b) => a.ordinal - b.ordinal);
  /* O assento não recorta o repertório no manifesto: ele leva os métodos do
     agente inteiros, como o catálogo do motor (`catalog_squads._membros`).
     `skillIds` vazio não é "sem recorte" para a ficha (`AgentCard`), é "nenhum
     método", e a seção Métodos ficava em branco. */
  const metodosDe = (slug: string) =>
    [...(agents.find((a) => a.slug === slug)?.methodBindings ?? [])]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((b) => b.methodSlug);
  return {
    id: squad.slug,
    name: squad.name,
    mission: squad.description,
    leadId: squad.synthesizerAgent ?? members[0]?.agentSlug ?? "",
    leadTitle: squad.orchestratorTitle,
    members: members.map((m) => ({ expertId: m.agentSlug, skillIds: metodosDe(m.agentSlug) })),
    // `category` fica ausente de propósito: no card do autor o badge é a
    // SITUAÇÃO (`lifecycle`), não o tema. O corpus não tem coluna de categoria
    // e derivá-la da receita seria adivinhação.
    keywords: [],
    // O entregável e o processo, que a ficha mostra no resumo. Aqui eles NÃO vêm
    // da rota do catálogo: o autor já tem o documento inteiro carregado, e pedir
    // ao motor o que está na mão seria uma volta a mais para o mesmo dado.
    //
    // Sem `recipe` os dois campos ficam ausentes, e não vazios: quem chama sem a
    // receita (a pré-visualização da criação) não sabe o processo, e "não sei" é
    // diferente de "não tem" — a ficha só desenha a seção quando há o que dizer.
    ...(recipe
      ? {
          deliverable: {
            form: formaDoTemplate(recipe.readoutTemplate),
            /* O nome do componente sai do mesmo retrato do corpus que a seção
               Entregável do compor já lê (`modulos-corpus.json`), e não do
               registro de render: aqui e no motor a ficha mostra o `nome:` do
               `modulo.yaml`. Módulo fora do retrato cai no próprio slug. */
            modules: (squad.deliverableModules ?? []).map((slug) => ({
              slug,
              name: loadModulosCorpus().modulos[slug]?.nome ?? slug,
            })),
          },
          phases: [...recipe.phases]
            .sort((a, b) => a.ordinal - b.ordinal)
            .map((f) => ({
              id: f.phaseId,
              name: f.spec.name || f.spec.primitive,
              primitive: f.spec.primitive,
            })),
        }
      : {}),
  };
}

/** `library/visual-artifacts/readout-opportunity-committee.html` → o basename sem
    extensão, que é a chave com que `readout-modules/` acha o layout. Mesma conta do
    `catalog_squads._forma_do_entregavel`, do lado do motor: as duas fontes da ficha
    têm de nomear a forma do mesmo jeito, senão a seção some para um autor e aparece
    para um cliente. */
function formaDoTemplate(template: string | null): string {
  if (!template) return "";
  const base = template.split("/").pop() ?? "";
  return base.endsWith(".html") ? base.slice(0, -".html".length) : base;
}
