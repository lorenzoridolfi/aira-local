import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { Badge } from "@aira/ui/components/badge";
import { ArtifactTree, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { cn } from "@/lib/utils";
import { agentAvatarIcon, fileIcon, folderIcon, leafIcon } from "@/components/shared/tree-icons";
import { Coluna, ColunaDoAberto, lembrarColuna, useColunaLembrada, type Passo } from "./Moldura";
import { plural } from "../lib/readout";
import { avatarSrcByName, expertAvatarSrc } from "../lib/expert-avatar";
import { useAgentRepertoire } from "../lib/agent-repertoire";
import { squadExpertIds } from "../lib/squad";
import {
  SQ,
  EX,
  PEX,
  PUSER,
  skillNodeId,
  methodsGroupId,
  dossiersGroupId,
  DOSSIER_DOC,
  FOLDER,
  FILE,
  openSquadIdOf,
  selectionToNodeId,
  selectionToAgentNodeId,
  selectionToAgentRootNodeId,
  toggleTreeOpen,
} from "../lib/squad-tree";
import { personaAvatarSrc, type PersonaMember } from "../lib/persona-profile";
import type { KnowledgeDoc } from "@/features/knowledge/knowledge-nav";
import { agentsOfTab, participantesDaAba, personasOfTab } from "../library/library-nav";
import {
  GRUPO_DOSSIES,
  GRUPO_METODOS,
  abertosDoRascunho,
  comMarcados,
  contagemDoRepertorio,
  marcadosDoRascunho,
  nosDeDossies,
  nosDeMetodos,
  type DossieDoCatalogo,
  type MetodoDoCatalogo,
} from "../lib/repertorio-em-edicao";
import type { EdicaoDoAgente } from "./use-edicao-do-agente";
import type { Expert, ExpertSkill, ExpertSquad, ExplorerSelection, AgentsTab } from "../types";
import { OrchestratorMark } from "../studio/compose/page/Faces";
import type { OrquestradorDoSquad } from "./OrchestratorPreview";

interface SquadTreePanelProps {
  squads: ExpertSquad[];
  experts: Expert[];
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  /** Time aberto por padrão (o sugerido/confirmado no flow). */
  activeSquadId?: string;
}

// ── Slots de ícone: os do app (components/shared/tree-icons), os mesmos que a
//    árvore de conhecimento e a do compor usam. ──

const expertAvatar = (expert: Expert) => agentAvatarIcon(expertAvatarSrc(expert));

// ── Builders de TreeNode[] compartilhados pelas duas árvores ──

/**
 * O repertório de um expert (Times ou Agentes): `Métodos` e `Dossiês` PENDURADOS
 * DIRETO no expert.
 *
 * Havia uma pasta "Repertório" envolvendo as duas — um clique a mais para chegar
 * ao que o nó do expert já promete, e um nível que não existe em lugar nenhum do
 * corpus. Mesma decisão do bloco de repertório do compor (CastSection): a palavra
 * é rótulo, não pasta. O ícone de pasta segue `openIds`.
 */
function buildRepertorioNodes(
  expertNodeId: string,
  expertId: string,
  skills: ExpertSkill[],
  dossiers: KnowledgeDoc[],
  openIds: ReadonlySet<string>,
): TreeNode[] {
  const metodos = methodsGroupId(expertNodeId);
  const dossies = dossiersGroupId(expertNodeId);
  return [
    {
      id: metodos,
      name: "Métodos",
      kind: "folder",
      icon: folderIcon(openIds.has(metodos)),
      children: ouVazio(
        skills.map((skill) => buildSkillNode(expertNodeId, expertId, skill, openIds)),
        metodos,
        "Nenhum método declarado",
      ),
    },
    {
      id: dossies,
      name: "Dossiês",
      kind: "folder",
      icon: folderIcon(openIds.has(dossies)),
      /* O ícone diz o FORMATO do arquivo, como na árvore de
         /canvas/library/dossiers — as duas listam o mesmo documento. */
      children: ouVazio(
        dossiers.map((doc) => ({
          id: DOSSIER_DOC(expertNodeId, doc.id),
          name: doc.name,
          kind: "file" as const,
          icon: fileIcon(doc.type),
          source: { kind: "dossier", expertId, docId: doc.id } satisfies ExplorerSelection,
        })),
        dossies,
        "Nenhum dossiê declarado",
      ),
    },
  ];
}

/**
 * A pasta vazia DIZ que está vazia, em vez de virar uma linha morta.
 *
 * Sem filho o `ArtifactTree` não desenha a seta, e "Dossiês" ficava parecendo
 * um accordion quebrado — quando a verdade é que 14 dos 23 agentes do corpus
 * declaram `dossiers: false` no card, e 5 não declaram método nenhum. Mesmo
 * idiom do socket vago da árvore do compor ("Nenhum assento ainda"): o vazio
 * aparece na tela em vez de sumir.
 *
 * A linha não tem `source` — não é selecionável, é um recado.
 */
function ouVazio(children: TreeNode[], parentId: string, texto: string): TreeNode[] {
  if (children.length > 0) return children;
  return [{ id: `${parentId}/vazio`, name: texto, kind: "file" }];
}

function buildSkillNode(
  expertNodeId: string,
  expertId: string,
  skill: ExpertSkill,
  openIds: ReadonlySet<string>,
): TreeNode {
  const nodeId = skillNodeId(expertNodeId, skill.id);
  const files: TreeNode[] = skill.files.map((file) => ({
    id: FILE(nodeId, file),
    name: file,
    kind: "file",
    icon: leafIcon,
    source: { kind: "artifact", expertId, skillId: skill.id, folder: null, file } satisfies ExplorerSelection,
  }));
  const folders: TreeNode[] = skill.folders.map((folder) => {
    const folderNodeId = FOLDER(nodeId, folder.name);
    return {
      id: folderNodeId,
      name: folder.name,
      kind: "folder",
      icon: folderIcon(openIds.has(folderNodeId)),
      children: folder.files.map((file) => ({
        id: FILE(folderNodeId, file),
        name: file,
        kind: "file",
        icon: leafIcon,
        source: {
          kind: "artifact",
          expertId,
          skillId: skill.id,
          folder: folder.name,
          file,
        } satisfies ExplorerSelection,
      })),
    };
  });
  const anexos = [...files, ...folders];
  return {
    id: nodeId,
    name: skill.name,
    kind: "skill",
    /* Sem anexo, o método É o card `<slug>.md` — e o ícone diz isso, como em
       /canvas/library/methods. Pasta só quando de fato há o que abrir dentro:
       é o caso dos experts do seed, cujas habilidades trazem arquivos. */
    icon: anexos.length > 0 ? folderIcon(openIds.has(nodeId)) : fileIcon(`${skill.id}.md`),
    source: { kind: "skill", expertId, skillId: skill.id } satisfies ExplorerSelection,
    children: anexos,
  };
}

// ── Árvore Times: squad → expert (avatar) → Métodos · Dossiês → … ──

function buildSquadNodes(
  squads: ExpertSquad[],
  experts: Expert[],
  openIds: ReadonlySet<string>,
  dossiersOf: (expert: Expert) => KnowledgeDoc[],
): TreeNode[] {
  return squads.map((squad) => {
    const members = squad.members
      .map((member) => ({
        expert: experts.find((e) => e.id === member.expertId),
        skillIds: member.skillIds,
      }))
      .filter((m): m is { expert: Expert; skillIds: string[] } => !!m.expert);
    return {
      id: SQ(squad.id),
      name: squadShortName(squad.name),
      kind: "squad",
      // Contagem de experts do time — badge na extremidade direita da linha
      // (o slot `meta` fica após o corpo flex-1). Só nos nós de squad (topo).
      meta: (
        <Badge variant="default" size="2xs" aria-label={`${members.length} experts`}>
          {members.length}
        </Badge>
      ),
      source: { kind: "squad", squadId: squad.id } satisfies ExplorerSelection,
      children: members.map(({ expert, skillIds }) =>
        buildSquadExpertNode(squad.id, expert, skillIds, openIds, dossiersOf),
      ),
    };
  });
}

function buildSquadExpertNode(
  squadId: string,
  expert: Expert,
  skillIds: string[],
  openIds: ReadonlySet<string>,
  dossiersOf: (expert: Expert) => KnowledgeDoc[],
): TreeNode {
  const expertNodeId = EX(squadId, expert.id);
  // Sob um time, só as habilidades habilitadas naquele time.
  const skills = expert.skills.filter((skill) => skillIds.includes(skill.id));
  return {
    id: expertNodeId,
    name: expert.name,
    kind: "expert",
    icon: expertAvatar(expert),
    source: { kind: "expert", expertId: expert.id } satisfies ExplorerSelection,
    children: buildRepertorioNodes(expertNodeId, expert.id, skills, dossiersOf(expert), openIds),
  };
}

// ── Árvore Agentes: expert/persona no topo (sem squad) ──

/** O agente como LINHA-BOTÃO: sem filhos e, por isso, sem seta de accordion.
    O repertório dele não mora mais aqui dentro — mora na coluna ao lado
    (`AgentRepertoirePanel`), e clicar é o que a enche. */
function buildAgentNode(expert: Expert): TreeNode {
  return {
    id: PEX(expert.id),
    name: expert.name,
    kind: "expert",
    icon: expertAvatar(expert),
    source: { kind: "expert", expertId: expert.id } satisfies ExplorerSelection,
  };
}

/** A persona como LINHA-BOTÃO na coluna dos agentes, com o rosto dela, o
    paralelo exato do agente: escolher abre a ficha. Até 14/09 a linha era o
    GRUPO, com três rostos sobrepostos, e as pessoas desciam para a coluna do
    repertório; a persona não tem repertório, então essa coluna não abre para
    ela. */
function buildPersonaNode({ user, group }: PersonaMember): TreeNode {
  return {
    id: PUSER(group.id, user.id),
    name: user.nome,
    kind: "file",
    icon: agentAvatarIcon(personaAvatarSrc(user)),
    source: { kind: "persona-user", personaGroupId: group.id, userId: user.id } satisfies ExplorerSelection,
  };
}

/** onActivate comum às duas árvores: nós-pasta só (re)selecionam ao ABRIR
    (espelha o `if (next) onSelect(...)` dos accordions antigos — fechar não
    mexe na seleção); folhas sempre selecionam. `openIds` é o estado PRÉ-toggle. */
function activateNode(
  node: TreeNode,
  openIds: ReadonlySet<string>,
  onSelect: (selection: ExplorerSelection) => void,
) {
  const sel = node.source as ExplorerSelection | undefined;
  if (!sel) return;
  if (node.children?.length && openIds.has(node.id)) return;
  onSelect(sel);
}

/**
 * Painel lateral da aba Times — árvore navegável sobre o ArtifactTree do DS:
 * Time → expert → Métodos · Dossiês → método → anexos (raiz + subpastas).
 * Selecionar expert mostra o perfil à direita; selecionar anexo renderiza o
 * preview do artefato. Squad e expert são accordions exclusivos; a expansão é
 * controlada (openIds) para aplicar a exclusividade e o auto-open por seleção
 * externa.
 */
export function SquadTreePanel({
  squads,
  experts,
  selection,
  onSelect,
  activeSquadId,
}: SquadTreePanelProps) {
  const [openIds, setOpenIds] = useState<Set<string>>(() =>
    activeSquadId ? new Set([SQ(activeSquadId)]) : new Set(),
  );
  const { dossiersOf } = useAgentRepertoire();

  // Expert vindo da seleção (inclui skill/artifact/dossier, que carregam o expertId).
  const selectedExpertId =
    selection && "expertId" in selection
      ? selection.expertId
      : null;

  // Selecionar um expert fora da árvore (ex.: card no detalhe do time) expande
  // o squad que o contém — exclusivo, sem mexer no que já estava aberto nele.
  useEffect(() => {
    if (!selectedExpertId) return;
    const squad = squads.find((t) => squadExpertIds(t).includes(selectedExpertId));
    if (squad) {
      setOpenIds((prev) => (prev.has(SQ(squad.id)) ? prev : new Set([SQ(squad.id)])));
    }
  }, [selectedExpertId, squads]);

  const treeNodes = useMemo(
    () => buildSquadNodes(squads, experts, openIds, dossiersOf),
    [squads, experts, openIds, dossiersOf],
  );
  const selectedId = selectionToNodeId(selection, openSquadIdOf(openIds));

  return (
    <aside className="flex h-full w-[260px] shrink-0 flex-col border-r border-border">
      <ScrollArea className="flex-1 min-h-0">
        {/* pt-6 alinha o 1º item com o topo do 1º card (grid usa p-6). */}
        <div className="px-3 pb-3 pt-6">
          <ArtifactTree
            nodes={treeNodes}
            mode="navigate"
            size="xs"
            openIds={openIds}
            onToggleOpen={(id) => setOpenIds((prev) => toggleTreeOpen(prev, id))}
            selectedId={selectedId}
            onActivate={(node) => activateNode(node, openIds, onSelect)}
          />
        </div>
      </ScrollArea>
    </aside>
  );
}

/**
 * A caixa do glifo na linha recolhida (`px-2` + o glifo). É ela que ancora o
 * tooltip junto ao rail, e não na borda da largura interna, invisível.
 *
 * A largura da lista e a do rail são as da `Coluna` da `Moldura` (15/09), e a
 * da coluna do repertório é a da `ColunaDoAberto` (18/09). O rail é um CORTE
 * da largura interna, e a largura dele é DERIVADA de onde o glifo cai — a
 * mesma conta do `CollapsibleAside`: 24px de respiro de cada lado (o `px-3` da
 * coluna + o `px-1` da lista + o `px-2` do item) com o avatar `size-4` no meio
 * (16 → 64). Até 14/09 havia um segundo rail, de 96px, para os três rostos do
 * grupo de persona; com a persona listada uma a uma, todo glifo é um rosto só.
 * Mexeu em `px-1`, `px-2` ou no tamanho do avatar? refaça a conta.
 */
const GLIFO = "max-w-8";

/**
 * Se a coluna de agentes está recolhida. `manual` é `null` enquanto ninguém
 * mexeu no chevron, e aí ela entra RECOLHIDA (2026-09-08).
 *
 * A seção abre na galeria, que já lista os mesmos agentes em cards, com nome,
 * lente e repertório. A coluna aberta ao lado dizia a mesma coisa em texto e
 * roubava a largura de um card por linha. Quem vai navegar agente a agente
 * expande uma vez, e a escolha da PESSOA passa a valer dali em diante.
 *
 * A regra anterior derivava o estado da SELEÇÃO (escolher um agente recolhia).
 * Ela não sobrevive ao default novo: sem seleção nenhuma, que é como se entra,
 * ela mandava abrir. `selection` continua governando o REALCE da linha, logo
 * abaixo, que é outra pergunta.
 *
 * Sem `manual`, vale a escolha `lembrada` das outras colunas (20/10): quem abriu
 * a coluna de Squads ou de Dossiês chega aqui com ela aberta.
 */
function agentesRecolhidos(manual: boolean | null, lembrada: boolean | null): boolean {
  return manual ?? !(lembrada ?? false);
}

const RECORTE: Partial<Record<AgentsTab, [string, string]>> = {
  "agent-expert": ["especialista", "especialistas"],
  "agent-stakeholder": ["stakeholder", "stakeholders"],
  "agent-persona": ["persona", "personas"],
  "agent-archived": ["arquivado", "arquivados"],
};

/** A trilha da lista: os agentes do catálogo, a variante escolhida e quem está
    aberto ("23 agentes / 16 especialistas / Analista de Mercado"). O primeiro
    passo volta aos cards de Todos, o segundo aos cards da variante. A persona
    conta à parte porque não vem do catálogo. */
export function trilhaDaLista({
  experts,
  personas,
  agentTab,
  selection,
  onTabChange,
  onReset,
  total,
  orquestradorTitulo,
}: {
  experts: Expert[];
  personas: PersonaMember[];
  agentTab: AgentsTab;
  selection: ExplorerSelection | null;
  onTabChange?: (tab: AgentsTab) => void;
  onReset?: () => void;
  /** O acervo inteiro, quando `experts` é um recorte que não o diz: na aba Arquivados
      a lista é a dos arquivados, e o primeiro passo segue contando os agentes. */
  total?: number;
  /** O título do orquestrador, para o passo do aberto quando é ele. Não entra na contagem:
      ele não é agente do acervo. */
  orquestradorTitulo?: string;
}): Passo[] {
  const passos: Passo[] = [
    {
      rotulo: plural(total ?? experts.length, "agente", "agentes"),
      onClick: () => {
        onTabChange?.("agent-all");
        onReset?.();
      },
    },
  ];
  const recorte = RECORTE[agentTab];
  if (recorte) {
    const n = agentsOfTab(experts, agentTab).length + personasOfTab(personas, agentTab).length;
    passos.push({ rotulo: plural(n, ...recorte), onClick: onReset });
  }
  const aberto =
    selection?.kind === "orchestrator"
      ? orquestradorTitulo
      : selection?.kind === "persona-user"
        ? personas.find((p) => p.group.id === selection.personaGroupId && p.user.id === selection.userId)?.user.nome
        : selection && "expertId" in selection
          ? experts.find((e) => e.id === selection.expertId)?.name
          : undefined;
  if (aberto) passos.push({ rotulo: aberto });
  return passos;
}

/** De quem é o repertório aberto, ou `null`. Só agente do catálogo tem
    repertório: a persona abre a ficha sem esta coluna. */
function repertorioAberto({
  experts,
  agentTab,
  selection,
}: {
  experts: Expert[];
  agentTab: AgentsTab;
  selection: ExplorerSelection | null;
}): Expert | null {
  const expertId =
    selection && "expertId" in selection
      ? selection.expertId
      : null;
  if (!expertId) return null;

  /* Procurado na lista DA ABA: seleção de fora dela (um stakeholder com a aba em
     Especialistas) não pode abrir o repertório de alguém que a coluna ao lado
     não está mostrando. Em "Todos" a lista tem as três variantes. */
  return agentsOfTab(experts, agentTab).find((e) => e.id === expertId) ?? null;
}

interface AgentsListPanelProps {
  experts: Expert[];
  /** Personas sintéticas, uma a uma (referência de /personas). */
  personas?: PersonaMember[];
  /** Aba ativa — dirige o que o painel mostra (controle único, no overview). */
  agentTab: AgentsTab;
  /** O agente que fica no topo, fora da ordem alfabética (o rascunho em criação). */
  rascunhoId?: string | null;
  /** Troca a aba do header; presente, o primeiro passo da trilha volta a Todos. */
  onAgentTabChange?: (tab: AgentsTab) => void;
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  /** Solta o aberto e volta aos cards: é o que os passos da trilha fazem. */
  onResetSelection?: () => void;
  /** Exibe o icon button de busca na linha "Agentes" (filtra a lista). */
  searchable?: boolean;
  /** Exibe o icon button de criar na linha "Agentes". */
  onCreateExpert?: () => void;
  /** O orquestrador do squad aberto: a primeira linha da lista. Ausente = não há. */
  orquestrador?: OrquestradorDoSquad;
}

/**
 * Coluna 1 do explorador de Agentes: a LISTA, plana, com rail.
 *
 * Cada agente (ou persona) é uma linha-botão sem seta: escolher não
 * expande nada, só diz de quem a coluna ao lado vai falar. E a coluna RECOLHE,
 * virando um rail de 64px só com os rostos.
 *
 * Não é `ArtifactTree`: aqui não há árvore nenhuma, e o pattern não sabe
 * recolher para rail nem pendurar tooltip na linha. A coluna que recolhe é a
 * `Coluna` da `Moldura` (15/09), a mesma das outras bibliotecas; o que é
 * desta lista é o rail de rostos e a política de quando recolher.
 *
 * Foi accordion até 08/09, e no editor de squad um drill-in que trocava a
 * coluna inteira pelo repertório. As duas formas custavam a lista: o accordion
 * empurrava os outros agentes para baixo do que abriu, e o drill-in os apagava,
 * cobrando uma volta para chegar ao próximo.
 *
 * Descartada também a revelação por HOVER: o rail nasce no caminho que o
 * ponteiro faz da sidebar para o conteúdo, então quem abriria o painel seria a
 * trajetória do cursor e não a pessoa; ele cobriria justamente a árvore que a
 * coluna 2 existe para mostrar; e no toque não há hover. Quem abre é o chevron,
 * como no `SquadExplorerModal` e no `CollapsibleAside`.
 */
export function AgentsListPanel({
  experts,
  personas = [],
  agentTab,
  rascunhoId,
  selection,
  onSelect,
  searchable = false,
  onCreateExpert,
  orquestrador,
}: AgentsListPanelProps) {
  /* `null` = ninguém mexeu no chevron, e aí quem decide é a seleção: escolher
     um agente recolhe, porque a partir dali o nome dele está no cabeçalho da
     coluna 2 e os nomes da lista já cumpriram o papel. Depois do primeiro
     clique no chevron a escolha da PESSOA passa a valer, e trocar de agente
     não mexe mais na largura. Automático é default, não gaiola. */
  const [recolhidaManual, setRecolhidaManual] = useState<boolean | null>(null);

  /* A aba ativa decide quem entra no painel; agentes e personas intercalados em
     ordem alfabética, na MESMA ordem da galeria (`participantesDaAba`). */
  const itens = useMemo<TreeNode[]>(
    () =>
      participantesDaAba(experts, personas, agentTab, rascunhoId).map((item) =>
        item.kind === "agent" ? buildAgentNode(item.expert) : buildPersonaNode(item.persona),
      ),
    [experts, personas, agentTab, rascunhoId],
  );

  /* Realce pelo nó-RAIZ: navegar num método do agente mantém o AGENTE aceso
     aqui, porque quem acende o método é a coluna do repertório. */
  const raizSelecionada = selectionToAgentRootNodeId(selection);
  const lembrada = useColunaLembrada();
  const recolhida = agentesRecolhidos(recolhidaManual, lembrada);
  const rostoDoOrquestrador = orquestrador ? avatarSrcByName(orquestrador.titulo) : null;

  /* Escolher um agente RECOLHE a coluna (2026-09-08). A partir do clique quem
     fala do escolhido é o painel ao lado, e a lista aberta repetia em texto os
     nomes que o rail já mostra em rosto, gastando 240px para isso.

     A dependência é a RAIZ selecionada, não a seleção inteira: navegar entre os
     métodos do mesmo agente não mexe na largura, e quem expandir a coluna com
     um agente aberto continua com ela aberta até escolher OUTRO. Recolher é
     consequência da escolha, não uma trava. */
  useEffect(() => {
    if (raizSelecionada) setRecolhidaManual(true);
  }, [raizSelecionada]);

  // Props reservadas para a linha "Agentes" (busca/criar) — ainda não usadas aqui.
  void searchable;
  void onCreateExpert;

  return (
    <Coluna
      label="Agentes"
      /* Sem `topo`: a trilha desta lista (`trilhaDaLista`) vai na linha do
         conteúdo, pela `Moldura` (18/09), e aqui fica só o chevron. */
      recolhida={recolhida}
      /* O chevron é a escolha da pessoa, e vale para as outras colunas; o
         recolher ao escolher um agente (o efeito acima) fica só aqui. */
      onRecolhidaChange={(agora) => {
        setRecolhidaManual(agora);
        lembrarColuna(!agora);
      }}
    >
      {/* Recolhida, o rail RECORTA a lista e sobra o rosto de cada linha; o
          `px-1` põe o centro do avatar no centro do rail (ver `LARGURA`). */}
      {(recolhida) => (
        <div className="flex flex-col gap-0.5 px-1">
          {orquestrador && (
            <LinhaDeAgente
              nome={orquestrador.titulo}
              avatar={
                rostoDoOrquestrador ? agentAvatarIcon(rostoDoOrquestrador) : <OrchestratorMark />
              }
              ativo={selection?.kind === "orchestrator"}
              recolhida={recolhida}
              onClick={() => onSelect({ kind: "orchestrator" })}
            />
          )}
          {itens.map((item) => (
            <LinhaDeAgente
              key={item.id}
              nome={item.name}
              avatar={item.icon}
              ativo={item.id === raizSelecionada}
              recolhida={recolhida}
              onClick={() => {
                const sel = item.source as ExplorerSelection | undefined;
                if (sel) onSelect(sel);
              }}
            />
          ))}
        </div>
      )}
    </Coluna>
  );
}

/**
 * Uma linha da lista. Recolhida ela encolhe para a caixa do glifo (`GLIFO`) —
 * é isso que ancora o tooltip junto ao rail em vez de na borda da largura
 * interna, invisível. Mesma anatomia do `CollapsibleAsideItem`.
 *
 * O `aria-label` é o nome em QUALQUER estado: no rail o texto está na tela mas
 * transparente, e um botão cujo nome acessível depende da largura é um botão
 * que some para quem usa leitor de tela.
 *
 * Exportada porque a lateral da ficha do squad (`SquadExplorerBody`) usa a MESMA
 * linha (14/09): as duas listam agentes ao lado de um painel e recolhem em rail.
 */
export function LinhaDeAgente({
  nome,
  avatar,
  ativo,
  recolhida,
  onClick,
}: {
  nome: string;
  avatar: ReactNode;
  ativo: boolean;
  recolhida: boolean;
  onClick: () => void;
}) {
  const botao = (
    <button
      type="button"
      onClick={onClick}
      aria-label={nome}
      aria-current={ativo ? "true" : undefined}
      className={cn(
        // h-7: a altura da linha `xs` das outras colunas (a `ArtifactRow`).
        "flex h-7 items-center gap-2.5 overflow-hidden rounded-md px-2 text-caption outline-none",
        "hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-ring/50",
        /* Duas velocidades na mesma transição: a largura acompanha a da coluna
           (300ms), a cor responde ao ponteiro na hora. Um `transition-*` do
           Tailwind sobrescreveria o outro — daí a propriedade explícita. */
        "[transition:max-width_300ms_ease-out,color_150ms,background-color_150ms]",
        recolhida ? GLIFO : "max-w-full",
        ativo ? "bg-accent/10 font-medium text-accent-foreground" : "text-foreground/80",
      )}
    >
      {avatar}
      <span
        className={cn(
          "truncate transition-opacity duration-300 ease-out",
          recolhida ? "opacity-0" : "opacity-100",
        )}
      >
        {nome}
      </span>
    </button>
  );

  if (!recolhida) return botao;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{botao}</TooltipTrigger>
      <TooltipContent side="right">{nome}</TooltipContent>
    </Tooltip>
  );
}

interface AgentRepertoirePanelProps {
  experts: Expert[];
  /** Aba ativa: a coluna só abre para o agente que a lista da aba mostra. */
  agentTab: AgentsTab;
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  /** Desfaz a escolha — é o que o botão de fechar faz. */
  onResetSelection?: () => void;
  /** A edição do agente aberto (22/10). Em edição a coluna ganha o Como pensa e
      troca o repertório pelo catálogo em checkboxes. Ausente = só leitura. */
  edicao?: EdicaoDoAgente;
  /** O catálogo que a pasta Métodos lista em edição. */
  metodos?: readonly MetodoDoCatalogo[];
  /** O catálogo que a pasta Dossiês lista em edição. */
  dossies?: readonly DossieDoCatalogo[];
  /** O "Criar método" do ⋮ da pasta Métodos em edição. */
  onCriarMetodo?: () => void;
}

const SEM_METODOS: readonly MetodoDoCatalogo[] = [];
const SEM_DOSSIES: readonly DossieDoCatalogo[] = [];

/**
 * Coluna 2 do explorador de Agentes: o REPERTÓRIO de quem está escolhido na
 * coluna 1 — `Métodos` e `Dossiês` do agente. A persona não tem repertório, e
 * com ela escolhida a coluna não existe (14/09; antes ela listava as pessoas
 * do grupo escolhido).
 *
 * O que ela mostra é DERIVADO da seleção, não estado próprio: a coluna, a ficha
 * à direita e o card da galeria falam sempre do mesmo agente, e por isso entrar
 * pelo card também enche esta coluna. Escolhido o agente, as duas pastas já vêm
 * abertas: chegar e ver duas linhas fechadas esconde justamente o que se veio
 * ver, e custa dois cliques por agente.
 */
export function AgentRepertoirePanel({
  experts,
  agentTab,
  selection,
  onSelect,
  onResetSelection,
  edicao,
  metodos = SEM_METODOS,
  dossies = SEM_DOSSIES,
  onCriarMetodo,
}: AgentRepertoirePanelProps) {
  /* Reservado: o fechar saiu em 08/09 e ninguém mais desfaz a escolha daqui. A
     prop fica no contrato porque os dois chamadores já a passam e ela volta no
     dia em que existir uma volta para a galeria. */
  void onResetSelection;

  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const { dossiersOf } = useAgentRepertoire();

  const agente = repertorioAberto({ experts, agentTab, selection });

  /* As pastas entram FECHADAS (2026-09-08). Escolher um agente abria as duas,
     e um agente com dez métodos e onze dossiês despejava vinte e uma linhas de
     uma vez: quem clicou queria ver QUEM é o agente, e a ficha ao lado é que
     responde isso. Abrir pasta é um segundo gesto, e agora é do usuário.

     O `agenteId` sobrevive como chave de reset: trocar de agente esquece o que
     estava aberto do anterior, senão a pasta do outro seguiria expandida sobre
     uma árvore que não é mais dele. */
  const agenteId = agente?.id ?? null;
  useEffect(() => {
    setOpenIds(new Set());
  }, [agenteId]);

  /* Em edição abre só o caminho até o que está marcado (usuário, 22/10): a
     pasta com método ou documento escolhido, e o método e o dossiê que têm
     marca dentro. O resto entra fechado, com a contagem à direita: o catálogo
     tem 45 métodos, e tudo aberto empurrava Dossiês para fora da tela. */
  const emEdicao = Boolean(agente && edicao?.editando);
  const [abertosNaEdicao, setAbertosNaEdicao] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (emEdicao && edicao) setAbertosNaEdicao(abertosDoRascunho(edicao.rascunho, metodos, dossies));
    // Só ao ENTRAR em edição: marcar e desmarcar depois não fecha o que a pessoa abriu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emEdicao, agenteId]);

  const treeNodes = useMemo<TreeNode[]>(() => {
    if (!agente) return [];
    /* "Perfil" ABRE a árvore e nomeia o que já está à direita: sem ele, a ficha
       do agente era o estado em que nada estava aceso, e não havia como voltar
       a ela depois de abrir um método. É o MESMO id do nó do agente
       (`PEX`), que é o que `selectionToAgentNodeId` devolve para uma seleção de
       expert — então ele acende sozinho, sem caso especial. Sem `children`,
       para o `ArtifactTree` desenhá-lo como linha-botão e não como pasta. */
    const perfil: TreeNode = {
      id: PEX(agente.id),
      name: "Perfil",
      kind: "file",
      /* Sem ícone: as duas linhas abaixo são pastas e o glifo delas diz isso.
         "Perfil" não é arquivo nem pasta, é o destino padrão, e um terceiro
         glifo só para ele sugeria uma terceira natureza que não existe. */
      source: { kind: "expert", expertId: agente.id } satisfies ExplorerSelection,
    };
    return [perfil, ...buildRepertorioNodes(
      PEX(agente.id),
      agente.id,
      agente.skills,
      dossiersOf(agente),
      openIds,
    )];
  }, [agente, dossiersOf, openIds]);

  /* Sem escolha a coluna NÃO EXISTE: nem rail, nem botão de abrir. Ela é o
     repertório de alguém, e sem esse alguém não há o que ela seja; um rail com
     chevron prometeria conteúdo que não há e gastaria largura para dizer isso.
     Foi um convite ("Escolha um agente…") entre a manhã e a tarde de 08/09, com
     a tela pronta: o convite ocupava uma coluna inteira para repetir o pedido
     que a lista ao lado já faz. */
  if (!agente) return null;

  /* Sem faixa de título e sem fechar (2026-09-08): a árvore é a primeira coisa
     da coluna. O título saiu porque o nome do agente já está na linha acesa da
     lista e no topo da ficha; o fechar saiu a pedido, e a linha "Perfil" ficou
     no lugar dele como jeito de voltar ao que a ficha mostra. A volta para a
     galeria é a trilha da lista (16/09). A coluna é a `ColunaDoAberto` da
     `Moldura` (18/09), a mesma de Dossiês e Métodos. */
  if (emEdicao && edicao) {
    return (
      <ColunaDoAberto label={agente.name}>
        <RepertorioEmEdicao
          agente={agente}
          edicao={edicao}
          metodos={metodos}
          dossies={dossies}
          selection={selection}
          onSelect={onSelect}
          abertos={abertosNaEdicao}
          onToggleAberto={(id) => setAbertosNaEdicao((prev) => toggleTreeOpen(prev, id))}
          onCriarMetodo={onCriarMetodo}
        />
      </ColunaDoAberto>
    );
  }

  return (
    <ColunaDoAberto label={agente.name}>
      <ArtifactTree
        nodes={treeNodes}
        mode="navigate"
        size="xs"
        openIds={openIds}
        onToggleOpen={(id) => setOpenIds((prev) => toggleTreeOpen(prev, id))}
        selectedId={selectionToAgentNodeId(selection)}
        onActivate={(node) => activateNode(node, openIds, onSelect)}
      />
    </ColunaDoAberto>
  );
}

/** A contagem à direita da pasta, como nas colunas de Dossiês e Métodos. */
const contagem = (n: number) => (
  <span className="text-tiny tabular-nums text-muted-foreground">{n}</span>
);

/**
 * A coluna do agente EM EDIÇÃO (22/10): Perfil · Métodos · Dossiês.
 *
 * Perfil navega (a ficha, com o card do Como pensa abaixo dela). Métodos e
 * Dossiês listam o CATÁLOGO em checkboxes, com o que o
 * agente usa marcado: método → modos, dossiê → documentos
 * (`lib/repertorio-em-edicao.ts`). As duas pastas são rótulo, não escolha, e por
 * isso não têm checkbox: marcar "Métodos" marcaria a biblioteca inteira.
 *
 * Duas árvores porque o `ArtifactTree` tem um modo só: a de cima navega, a de
 * baixo marca. Marcar não abre o método nem o documento à direita: em edição o
 * clique é escolha, e a prévia volta quando a edição termina.
 */
function RepertorioEmEdicao({
  agente,
  edicao,
  metodos,
  dossies,
  selection,
  onSelect,
  abertos,
  onToggleAberto,
  onCriarMetodo,
}: {
  agente: Expert;
  edicao: EdicaoDoAgente;
  metodos: readonly MetodoDoCatalogo[];
  dossies: readonly DossieDoCatalogo[];
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  abertos: ReadonlySet<string>;
  onToggleAberto: (id: string) => void;
  onCriarMetodo?: () => void;
}) {
  const { rascunho, setRascunho } = edicao;
  const navegacao: TreeNode[] = [
    {
      id: PEX(agente.id),
      name: "Perfil",
      kind: "file",
      source: { kind: "expert", expertId: agente.id } satisfies ExplorerSelection,
    },
  ];

  const marcados = useMemo(
    () => marcadosDoRascunho(rascunho, metodos, dossies),
    [rascunho, metodos, dossies],
  );
  const { metodos: nMetodos, documentos: nDocumentos } = contagemDoRepertorio(rascunho);
  const comIcones = (nos: TreeNode[]): TreeNode[] =>
    nos.map((no) =>
      no.children
        ? { ...no, icon: folderIcon(abertos.has(no.id)), children: comIcones(no.children) }
        : { ...no, icon: leafIcon },
    );
  const repertorio: TreeNode[] = [
    {
      id: GRUPO_METODOS,
      name: "Métodos",
      kind: "folder",
      selectable: false,
      icon: folderIcon(abertos.has(GRUPO_METODOS)),
      ...(onCriarMetodo
        ? {
            actions: [{ id: "criar", label: "Criar método", onSelect: onCriarMetodo }],
            actionsIdle: contagem(nMetodos),
          }
        : { meta: contagem(nMetodos) }),
      children: comIcones(nosDeMetodos(metodos, rascunho)),
    },
    {
      id: GRUPO_DOSSIES,
      name: "Dossiês",
      kind: "folder",
      selectable: false,
      icon: folderIcon(abertos.has(GRUPO_DOSSIES)),
      meta: contagem(nDocumentos),
      children: comIcones(nosDeDossies(dossies)),
    },
  ];

  return (
    <div className="flex flex-col gap-0.5">
      <ArtifactTree
        nodes={navegacao}
        mode="navigate"
        size="xs"
        selectedId={selectionToAgentNodeId(selection)}
        onActivate={(node) => onSelect(node.source as ExplorerSelection)}
      />
      <ArtifactTree
        nodes={repertorio}
        mode="select"
        size="xs"
        openIds={abertos}
        onToggleOpen={onToggleAberto}
        selectedIds={marcados}
        onSelectionChange={(next) =>
          setRascunho((r) => comMarcados(r, metodos, dossies, next))
        }
      />
    </div>
  );
}

/** "Time de Discovery" → "Discovery" — usado onde o contexto já diz "time". */
export function squadShortName(name: string): string {
  const short = name.replace(/^time de\s+/i, "").trim();
  return short.charAt(0).toUpperCase() + short.slice(1);
}
