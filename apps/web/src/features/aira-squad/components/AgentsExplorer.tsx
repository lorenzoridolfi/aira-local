import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
/* Cópia local: o painel de `features/knowledge` é o da tela Conhecimento que
   está no ar, sem o "Usado por" nem a leitura read-only do corpus que os
   dossiês do agente pedem. Ver `../studio/knowledge/LEIA-ME.md`. */
import { KnowledgeDocPanel } from "../studio/knowledge/KnowledgeDocPanel";
import { downloadDoc } from "@/features/knowledge/knowledge-upload";
import { AgentRepertoirePanel, AgentsListPanel, trilhaDaLista } from "./AgentsExplorerPanel";
import { Moldura, SOB_A_TRILHA, Trilha } from "./Moldura";
import { AgentCard, OrchestratorAgentCard, PersonaAgentCard, type AgentDraft } from "./AgentCard";
import { OrchestratorPreview, type OrquestradorDoSquad } from "./OrchestratorPreview";
import type { AgentMethodOption, EstadoDoCatalogo } from "./PickMethodDialog";
import { ArtifactPreview } from "./ArtifactPreview";
import { SkillView } from "./SkillView";
import { PersonaUserPreview } from "./PersonaUserPreview";
import { gruposDasPersonas, type PersonaMember } from "../lib/persona-profile";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import { useAgentRepertoire } from "../lib/agent-repertoire";
import { MethodDetailPanel } from "../studio/shelf/MethodDetailPanel";
import type { AgentPerspective } from "../studio/lib/agent-persona";
import type { Expert, ExplorerSelection, AgentsTab } from "../types";
import { participantesDaAba } from "../library/library-nav";
import { DETAIL_MAX_WIDTH } from "../lib/catalog-card";

/* Recusa nomeada — o mesmo idiom da estante de métodos: a ação EXISTE e diz
   por que ainda não age, em vez de sumir. Vale para BAIXAR e CRIAR TIPO, que
   dependem do repositório do motor. EDITAR não entra aqui: método e dossiê
   são leitura neste painel (21/09), e leitura se faz tirando a prop de
   gravar, não pondo um Salvar que recusa. */
const MOTIVO_METODO = "Os cards de método vêm do repositório do motor.";

const recusaMetodo = (acao: string) =>
  toast.info(`${acao} ainda não está disponível.`, { description: MOTIVO_METODO });

const GRID_CLASS =
  "grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4";

interface AgentsExplorerProps {
  experts: Expert[];
  /** Personas sintéticas, uma a uma, com o grupo de /personas de cada uma
      (`personasDosGrupos`). Já filtradas pela busca de quem chama. */
  personas?: PersonaMember[];
  /** Os grupos de personas do escopo, quando quem chama já os tem.
   *
   * Presente = a barra de grupos sai DAQUI, e não das pessoas da lista. É o que a lista
   * PAGINADA exige (spec `api-ai-squad-v4-participants/pagination.md`): derivar os grupos
   * das pessoas carregadas esconderia os grupos que só aparecem nas páginas seguintes. O
   * "Todos" fica (06/10): quem chama recorta no servidor, e "Todos" é pedir sem grupo.
   *
   * Ausente = a barra sai das pessoas da lista, como antes. */
  personaGroups?: readonly PersonaGroup[];
  /** Qual grupo está aberto agora (`null` = Todos, ou fora da sub-aba Personas). É por aqui
      que quem recorta no servidor sabe o `group_id` a pedir. Dispara na montagem. */
  onPersonaGroupChange?: (grupoId: string | null) => void;
  /** O que vem logo abaixo da grade da galeria — a sentinela da rolagem infinita, para
      quem carrega a lista em páginas. Ausente = nada. */
  rodapeDaGaleria?: ReactNode;
  /** A frase da sub-aba Personas quando não há ninguém a mostrar. Ausente cai em
      "Nenhuma persona sintética gerada ainda." — que é uma afirmação sobre o acervo, e
      portanto errada enquanto ele carrega, falha, ou nem foi pedido. Carregando, erro e
      "escolha um cliente" são decisão de quem chama; este catálogo não sabe de onde as
      personas vêm. */
  personasVazio?: ReactNode;
  selection: ExplorerSelection | null;
  onSelect: (selection: ExplorerSelection) => void;
  /** Volta à visão geral (todos os cards) ao clicar no label "Agentes". */
  onResetSelection?: () => void;
  /** Abre o form de edição do perfil (expert/stakeholder) selecionado. */
  onEditExpert?: (expert: Expert) => void;
  /** Troca a ilustração do perfil aberto. Presente = a imagem do card ganha a
      camada de hover com a câmera; ausente = imagem só de leitura. Vai junto
      com o `onEditExpert`: é a mesma permissão, em outro gesto. */
  onChangeExpertImage?: (expert: Expert, file: File) => void;
  /** Presente = a ficha do agente ganha o botão Editar/Salvar e se edita no
      lugar, sem modal. Só o compor passa: a biblioteca é consulta
      (2026-09-08). Chega com o rascunho INTEIRO, no "Salvar"; quem persiste é
      o chamador. */
  onSaveAgent?: (expert: Expert, rascunho: AgentDraft) => boolean | void | Promise<boolean | void>;
  /** Quais agentes a ficha deixa editar, quando `onSaveAgent` está presente.
      Ausente = todos. Existe porque a lista mistura duas fontes: o agente do
      corpus, que tem card e se grava, e o da vitrine, que não tem onde pousar
      um update. Sem este recorte a ficha oferecia Editar para os dois, e o
      Salvar do segundo era descartado em silêncio. */
  podeAutorarAgente?: (expert: Expert) => boolean;
  /** Confirmação antes de descartar um rascunho alterado — repassada à ficha. */
  confirmarDescarte?: () => Promise<boolean>;
  /** Arquiva e exclui o agente aberto (ícones da ficha, 15/10). Seguem o mesmo recorte do
      `onSaveAgent`: quem não pode autorar também não arquiva nem exclui. Este explorer só
      REPASSA — a confirmação e o diálogo de recusa por uso são de quem chama. */
  onArchiveAgent?: (expert: Expert) => void;
  onDeleteAgent?: (expert: Expert) => void;
  /** Abre o editor completo do agente (lente e tensões). Mesmo recorte do `onSaveAgent`. */
  onOpenAgentEditor?: (expert: Expert) => void;
  /** Presente = a lista é a do arquivo (Squad Studio, 15/10): a ficha só lê e leva estas
      ações (Restaurar e Excluir) no lugar das de autoria. */
  acoesDoArquivado?: (expert: Expert) => ReactNode;
  /** Os checkboxes da grade (Squad Studio, 15/10): só agente se marca, persona não.
      Ausente = cards sem checkbox. */
  selecao?: { marcados: ReadonlySet<string>; onToggle: (expertId: string, marcado: boolean) => void };
  /** As ações sobre os marcados, na linha da trilha (`Moldura.acoesDaTrilha`). */
  acoesDaTrilha?: ReactNode;
  /** O acervo inteiro para a trilha, quando `experts` é o recorte do arquivo. */
  totalDeAgentes?: number;
  /** Leva o método/dossiê do repertório ao editor dele (as seções Métodos e
      Dossiês). Ausente = o painel de leitura não oferece o caminho. */
  onEditarMetodo?: (slug: string) => void;
  onEditarDossie?: (docId: string) => void;
  /** Métodos cadastrados na biblioteca — o seletor do repertório da ficha. */
  methodCatalog?: readonly AgentMethodOption[];
  /** Carregando / erro do catálogo acima — o seletor diz qual dos dois aconteceu. */
  methodCatalogStatus?: EstadoDoCatalogo;
  /** A ficha do agente aberto começa em edição (11/09): é como "Editar
      agente" do menu do assento e o agente recém-criado chegam aqui. */
  editarAoAbrir?: boolean;
  /** A ficha saiu do modo edição (Salvar = `true`, Cancelar = `false`). */
  onEditingEnd?: (expert: Expert, salvou: boolean) => void;
  /** Os squads que usam o agente aberto — o "Usado por" da ficha.
   *
   * ⚠ **Ninguém passa desde a T18**, e ausente a ficha simplesmente não diz. O compor
   * passava `squadsUsingAgent(state, …)`, mas `state.squads` é a fixture do repositório:
   * nada despacha uma lista de squads do banco para a loja, e `GET /squad/v1/squads`
   * devolve `members_count`, não o elenco. A prop fica porque o dia em que existir
   * `GET /squad/v1/agents/{slug}/usos` é uma linha no chamador, não uma prop nova. */
  squadsUsing?: (expertId: string) => readonly string[];
  /** Ponto de vista e raciocínio do agente aberto, da prosa do card (15/09).
      Mesmo caso do `squadsUsing`: só o compor tem a prosa (a loja), e a
      biblioteca não passa. `undefined` = a ficha não mostra as seções. */
  perspectiveOf?: (expertId: string) => AgentPerspective | undefined;
  /** Busca na linha "Agentes" do painel (filtra a lista). */
  searchable?: boolean;
  /** Presente = a galeria abre com o card fantasma "+ Criar agente" (ou
      "Criar stakeholder", pela aba), o mesmo gesto do "+ Criar squad" da
      prateleira de squads (11/09). É o par do botão do cabeçalho: quem passa
      um passa o outro. Na aba de personas não há card, porque persona nasce
      em /personas. */
  onCreateExpert?: () => void;
  /** O agente recém-criado, ainda sem nome de verdade ("Novo agente"): fica no TOPO
      da galeria e da lista, fora da ordem alfabética, enquanto a ficha dele está
      aberta. Ausente = todos em ordem. */
  rascunhoId?: string | null;
  /** Aba ativa (controlada pelo header) — filtra a galeria e o painel. */
  agentTab: AgentsTab;
  /** Troca a aba do header, pela trilha da lista. */
  onAgentTabChange?: (tab: AgentsTab) => void;
  /** Conteúdo da área de preview quando nada está selecionado. Omitido cai
      na visão geral com todos os cards de perfil. */
  emptyState?: ReactNode;
  /** O cabeçalho da seção (abas, busca, ações), renderizado DENTRO da coluna do
      conteúdo — não acima de tudo.

      Era irmão do explorer até 2026-09-08, uma faixa por cima das duas colunas,
      e por isso reservava à esquerda uma célula da largura da navegação. Só que
      essa largura MUDA (a coluna de agentes recolhe em rail de 64/96 ou abre em
      240, e a do repertório vai e vem), então a célula ora sobrava ora faltava,
      e mantê-las em sincronia custava estado subido até a página. Aqui a
      navegação tem ALTURA TOTAL e passa por fora do cabeçalho: sem célula, nada
      a sincronizar. */
  header?: ReactNode;
  /** O orquestrador do squad aberto (Squad Studio, 20/10): primeiro da galeria e da
      lista, e o clique abre o resumo dele. Quem chama decide quando ele entra (aba e
      busca); ausente = não há. */
  orquestrador?: OrquestradorDoSquad;
}

/**
 * Catálogo navegável de Agentes: painel lateral recortado pela aba (Todos,
 * Especialistas, Stakeholders, Personas) + item selecionado renderizado à
 * direita. As personas referenciam /personas (fonte única). Usado na aba
 * Agentes da biblioteca.
 */
export function AgentsExplorer({
  experts,
  personas = [],
  personaGroups,
  onPersonaGroupChange,
  rodapeDaGaleria,
  personasVazio,
  selection,
  onSelect,
  agentTab,
  onAgentTabChange,
  onResetSelection,
  onEditExpert,
  onChangeExpertImage,
  onSaveAgent,
  podeAutorarAgente,
  confirmarDescarte,
  onArchiveAgent,
  onOpenAgentEditor,
  onDeleteAgent,
  acoesDoArquivado,
  selecao,
  acoesDaTrilha,
  totalDeAgentes,
  onEditarMetodo,
  onEditarDossie,
  methodCatalog,
  methodCatalogStatus,
  editarAoAbrir,
  onEditingEnd,
  squadsUsing,
  perspectiveOf,
  searchable,
  onCreateExpert,
  rascunhoId,
  emptyState,
  header,
  orquestrador,
}: AgentsExplorerProps) {
  /* No arquivo a ficha só lê: nada de Salvar, Arquivar nem Excluir de autoria. */
  const autora = acoesDoArquivado ? undefined : onSaveAgent;
  const podeAutorar = (e: Expert) => Boolean(autora) && (podeAutorarAgente?.(e) ?? true);
  const { dossiersOf, methodOf, agentsUsingMethod, agentsUsingDossier } =
    useAgentRepertoire();
  /* Os avatares que algum agente da lista usa: o recorte "Em uso" da
     biblioteca de avatares da ficha (16/09). A lista inteira, não a da aba. */
  const avataresEmUso = useMemo(
    () => new Set(experts.flatMap((e) => (e.avatarUrl ? [e.avatarUrl] : []))),
    [experts],
  );

  const expertId =
    selection?.kind === "expert" ||
    selection?.kind === "skill" ||
    selection?.kind === "artifact" ||
    selection?.kind === "dossier"
      ? selection.expertId
      : null;
  const expert = expertId ? experts.find((e) => e.id === expertId) ?? null : null;
  const skill =
    (selection?.kind === "artifact" || selection?.kind === "skill") && expert
      ? expert.skills.find((s) => s.id === selection.skillId) ?? null
      : null;
  /* O CARD do método selecionado. A habilidade do `Expert` traz só nome e
     descrição (o backend a monta do vínculo); o card `.md` mora no corpus, e é
     ele que o painel de /canvas/library/methods mostra. Sem corpus montado,
     `null` — e a tela cai no `SkillView` de antes. */
  const method = selection?.kind === "skill" ? methodOf(selection.skillId) : null;
  /* O dossiê selecionado, resolvido na MESMA lista que a lateral listou. */
  const dossier =
    selection?.kind === "dossier" && expert
      ? dossiersOf(expert).find((d) => d.id === selection.docId) ?? null
      : null;
  // Persona escolhida na lista ou no card → perfil renderizado inline.
  const personaUser =
    selection?.kind === "persona-user"
      ? personas.find(
          (p) => p.group.id === selection.personaGroupId && p.user.id === selection.userId,
        )?.user ?? null
      : null;

  /* O grupo escolhido na barra da aba Personas (14/09). Recorta a grade E a
     lista da esquerda, como a barra do cabeçalho recorta as duas. A escolha é
     guardada, mas só VALE na aba Personas e enquanto o grupo está entre os que
     a lista traz: a busca pode tirá-lo, e aí a barra volta a Todos sozinha, sem
     efeito que sincronize. */
  const [grupoEscolhido, setGrupoEscolhido] = useState<string | null>(null);
  const ehPersona = agentTab === "agent-persona";
  const gruposDaLista = useMemo(() => gruposDasPersonas(personas), [personas]);
  /* Com `personaGroups`, os grupos da barra são os de quem chama (ver a prop). */
  const gruposControlados = personaGroups !== undefined;
  const grupos = personaGroups ?? gruposDaLista;
  const escolhaValida = grupos.some((g) => g.id === grupoEscolhido) ? grupoEscolhido : null;
  const grupoAtivo = ehPersona ? escolhaValida : null;
  const personasDaBarra = useMemo(
    () => (grupoAtivo ? personas.filter((p) => p.group.id === grupoAtivo) : personas),
    [personas, grupoAtivo],
  );
  /* Um grupo só não é escolha quando a barra sai das pessoas: seria Todos e ele, com a
     mesma grade. Controlada, ela fica mesmo com um: a lista é paginada, e o grupo pode
     não ter aparecido ainda nas pessoas carregadas. */
  const comBarraDeGrupos =
    ehPersona && (gruposControlados ? grupos.length > 0 : grupos.length > 1);
  /* Avisar em efeito, e não no `escolherGrupo`: a queda para fora da aba Personas e o
     grupo que some da barra (troca de cliente) não passam por clique nenhum, e quem recorta
     no servidor precisa saber deles também. */
  useEffect(() => {
    onPersonaGroupChange?.(grupoAtivo);
  }, [grupoAtivo, onPersonaGroupChange]);
  const escolherGrupo = (grupoId: string | null) => {
    setGrupoEscolhido(grupoId);
    /* Com a ficha de alguém aberta, trocar de grupo volta à grade do grupo: a
       ficha de uma pessoa que a lista ao lado deixou de mostrar se leria como
       defeito. */
    if (selection) onResetSelection?.();
  };

  return (
    /* A `Moldura` das bibliotecas (15/09; este grid foi o original, de
       2026-09-08, e as outras telas o copiaram): o cabeçalho ATRAVESSA a
       largura toda, sobre a coluna do conteúdo, e as colunas começam abaixo
       dele. As abas dizem o que a seção inteira mostra, inclusive o que a
       navegação lista, então elas mandam nas duas colunas.

       A NAVEGAÇÃO é UM nível só (2026-09-08). O repertório era a segunda
       coluna e desceu para dentro da moldura, ao lado do preview: ele fala do
       agente ABERTO, e o que fala do aberto pertence ao conteúdo, não à
       navegação. É o `aberto` da moldura: os arquivos do agente à esquerda,
       o que estiver aberto à direita, e sem escolha a linha inteira é do
       preview. A lista entra por `lateral` porque recolhe num rail de rostos,
       com política própria de quando recolher. */
    <Moldura
      header={header}
      trilha={
        <Trilha
          passos={trilhaDaLista({
            experts,
            personas: personasDaBarra,
            agentTab,
            selection,
            onTabChange: onAgentTabChange,
            onReset: onResetSelection,
            total: totalDeAgentes,
            orquestradorTitulo: orquestrador?.titulo,
          })}
        />
      }
      acoesDaTrilha={acoesDaTrilha}
      lateral={
        <AgentsListPanel
          experts={experts}
          personas={personasDaBarra}
          agentTab={agentTab}
          rascunhoId={rascunhoId}
          selection={selection}
          onSelect={onSelect}
          searchable={searchable}
          orquestrador={orquestrador}
        />
      }
      aberto={
        <AgentRepertoirePanel
          experts={experts}
          agentTab={agentTab}
          selection={selection}
          onSelect={onSelect}
          onResetSelection={onResetSelection}
        />
      }
    >
      {/* Fora do ScrollArea: a barra fica no lugar enquanto a grade rola. Com
          ela, é a barra que fica logo abaixo da trilha (`SOB_A_TRILHA`), e o
          que vem depois dela guarda o próprio respiro. */}
      {comBarraDeGrupos && (
        <div className={cn("min-w-0 shrink-0 px-6 pt-6", SOB_A_TRILHA)}>
          <PersonaGroupTabs
            grupos={grupos}
            value={grupoAtivo}
            onChange={escolherGrupo}
          />
        </div>
      )}
      {/* Método e dossiê abrem o painel DA BIBLIOTECA — o mesmo componente de
          /canvas/library/methods e /canvas/library/dossiers, não uma segunda
          leitura do mesmo arquivo. Ficam FORA do ScrollArea abaixo porque cada
          um traz o próprio (aninhar dois faria a barra de rolagem interna
          brigar com a de fora). */}
      {method && expert ? (
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", comBarraDeGrupos && "pt-4")}>
          <MethodDetailPanel
            method={method}
            usedBy={agentsUsingMethod(method.slug)}
            onDownload={() => recusaMetodo("Baixar o card do método")}
            onEditarNaBiblioteca={
              onEditarMetodo ? () => onEditarMetodo(method.slug) : undefined
            }
            /* SEM `onSave` de propósito (decisão de 18/09): o repertório do
               agente é leitura, e quem edita o card é a seção Métodos. Até
               21/09 ia aqui uma recusa, e o painel, por RECEBER a prop,
               desenhava os campos, o Salvar/Reverter e o helper "Salvar vale
               nesta sessão do navegador" — prometia a gravação que o clique
               depois negava. Omitida, a superfície inteira vira leitura. */
            onCreateKind={() => recusaMetodo("Criar tipo")}
            onClose={() => onSelect({ kind: "expert", expertId: expert.id })}
          />
        </div>
      ) : dossier && expert ? (
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", comBarraDeGrupos && "pt-4")}>
          <KnowledgeDocPanel
            doc={dossier}
            usedBy={agentsUsingDossier(dossier.id, experts)}
            onDownload={() => {
              if (!downloadDoc(dossier)) {
                toast.info("Sem arquivo pra baixar no mock — este doc é só metadados");
              }
            }}
            /* Sem `onSave`, como em Métodos acima: aqui o dossiê é referência
               do agente, e quem o edita é a seção Dossiês. A recusa que
               morava nesta prop fazia o painel desenhar renomear, Salvar e o
               editor de conteúdo só para negar tudo no clique. */
            onEditarNaBiblioteca={
              onEditarDossie ? () => onEditarDossie(dossier.id) : undefined
            }
            onClose={() => onSelect({ kind: "expert", expertId: expert.id })}
          />
        </div>
      ) : (
        /* Habilidade e artefato ocupam a largura disponível; só o perfil do
           expert permanece como card centralizado (mesmo padrão do Times). */
        <ScrollArea className="min-h-0 min-w-0 flex-1">
          <div className={cn("flex flex-col gap-4 p-6", comBarraDeGrupos ? "pt-4" : SOB_A_TRILHA)}>
            {selection?.kind === "artifact" && expert && skill ? (
              <ArtifactPreview
                expert={expert}
                skill={skill}
                folder={selection.folder}
                file={selection.file}
              />
            ) : selection?.kind === "skill" && expert && skill ? (
              <SkillView expert={expert} skill={skill} secao="Métodos" />
            ) : selection?.kind === "expert" && expert ? (
              /* Editar sempre visível no canto do card — icon ghost button xs
                 (rótulo no tooltip + aria-label, já que é só ícone). Este é o
                 caminho do MODAL (`AgentFormDialog`); onde a ficha se edita no
                 lugar (`onSaveAgent`), o botão é o da própria ficha, com texto,
                 e os dois no mesmo canto seriam dois "Editar" empilhados. */
              /* Onde a ficha se autora, a barra dela (contagem de squads e Editar)
                 fica FORA do card, à direita (16/09): a largura máxima vai no
                 card, e a linha fica livre para a barra caber ao lado. Onde a
                 ficha só se lê, o lápis abaixo mora no canto do card, e a
                 largura continua na linha, que é o que o posiciona. */
              <div className={cn("relative w-full", !onSaveAgent && DETAIL_MAX_WIDTH)}>
                {onEditExpert && !onSaveAgent && !acoesDoArquivado && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label="Editar"
                        onClick={() => onEditExpert(expert)}
                        className="absolute right-3 top-3 z-10"
                      >
                        <Pencil />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="left">Editar</TooltipContent>
                  </Tooltip>
                )}
                <AgentCard
                  expert={expert}
                  variant="detail"
                  className={cn("w-full", onSaveAgent && DETAIL_MAX_WIDTH)}
                  onSkillClick={(s) =>
                    onSelect({ kind: "skill", expertId: expert.id, skillId: s.id })
                  }
                  onChangeImage={
                    onChangeExpertImage
                      ? (file) => onChangeExpertImage(expert, file)
                      : undefined
                  }
                  /* O recorte é por AGENTE, não pela tela: a lista mistura o
                     que veio do corpus com o que só existe na vitrine, e só o
                     primeiro tem onde gravar. Quem não passa no recorte abre a
                     ficha em leitura, sem o botão Editar. A medida do card
                     continua saindo de `onSaveAgent` (a superfície), para a
                     aba não mudar de largura de um agente para o outro. */
                  onSaveAgent={
                    autora && podeAutorar(expert)
                      ? (rascunho) => autora(expert, rascunho)
                      : undefined
                  }
                  confirmarDescarte={confirmarDescarte}
                  /* Mesmo recorte do `onSaveAgent`: quem não pode autorar não arquiva nem
                     exclui. No arquivo, as ações são as do arquivado. */
                  onArchive={
                    onArchiveAgent && podeAutorar(expert) ? () => onArchiveAgent(expert) : undefined
                  }
                  onDelete={
                    onDeleteAgent && podeAutorar(expert) ? () => onDeleteAgent(expert) : undefined
                  }
                  onOpenEditor={
                    onOpenAgentEditor && podeAutorar(expert)
                      ? () => onOpenAgentEditor(expert)
                      : undefined
                  }
                  acoesDeLeitura={acoesDoArquivado?.(expert)}
                  methodCatalog={methodCatalog}
                  methodCatalogStatus={methodCatalogStatus}
                  editarAoAbrir={editarAoAbrir}
                  onEditingEnd={
                    onEditingEnd ? (salvou) => onEditingEnd(expert, salvou) : undefined
                  }
                  usedBy={squadsUsing?.(expert.id)}
                  avatarsInUse={avataresEmUso}
                  perspective={perspectiveOf?.(expert.id)}
                />
              </div>
            ) : selection?.kind === "persona-user" && personaUser ? (
              <PersonaUserPreview user={personaUser} comCracha />
            ) : selection?.kind === "orchestrator" && orquestrador ? (
              <OrchestratorPreview orquestrador={orquestrador} />
            ) : emptyState ? (
              emptyState
            ) : (
              <ProfilesOverview
                experts={experts}
                personas={personasDaBarra}
                personasVazio={personasVazio}
                onSelect={onSelect}
                agentTab={agentTab}
                onCreate={onCreateExpert}
                rodape={rodapeDaGaleria}
                rascunhoId={rascunhoId}
                selecao={selecao}
                orquestrador={orquestrador}
              />
            )}
          </div>
        </ScrollArea>
      )}
    </Moldura>
  );
}

/** Galeria do overview de Agentes — cards da aba ativa (a aba vive no header).
    Todo card abre a ficha ao lado, a persona inclusive: até 14/09 a grade
    mostrava o GRUPO de personas e ele abria o modal de /personas. Em "Todos"
    as três variantes dividem a grade, intercaladas em ordem alfabética de
    nome (`participantesDaAba`), com o rascunho em criação no topo. */
function ProfilesOverview({
  experts,
  personas,
  personasVazio,
  onSelect,
  agentTab,
  onCreate,
  rodape,
  rascunhoId,
  selecao,
  orquestrador,
}: {
  experts: Expert[];
  personas: PersonaMember[];
  /** A frase do vazio da sub-aba Personas; ausente cai na afirmação sobre o acervo. */
  personasVazio?: ReactNode;
  onSelect: (selection: ExplorerSelection) => void;
  agentTab: AgentsTab;
  /** Card fantasma de criar, primeiro da grade; ausente = galeria só de leitura. */
  onCreate?: () => void;
  /** Logo abaixo da grade (a sentinela da rolagem infinita). */
  rodape?: ReactNode;
  /** O agente que fica no topo, fora da ordem alfabética (o rascunho em criação). */
  rascunhoId?: string | null;
  selecao?: AgentsExplorerProps["selecao"];
  /** Primeiro da grade, antes dos agentes (só o Squad Studio passa). */
  orquestrador?: OrquestradorDoSquad;
}) {
  const ehPersona = agentTab === "agent-persona";
  const participantes = participantesDaAba(experts, personas, agentTab, rascunhoId);

  if (agentTab === "agent-archived" && participantes.length === 0) {
    return <EmptyTab>Nenhum agente arquivado.</EmptyTab>;
  }
  if (ehPersona && participantes.length === 0) {
    return <EmptyTab>{personasVazio ?? "Nenhuma persona sintética gerada ainda."}</EmptyTab>;
  }
  return participantes.length === 0 && !onCreate && !orquestrador ? (
    <EmptyTab>Nenhum perfil nesta categoria ainda.</EmptyTab>
  ) : (
    <>
      <div className={GRID_CLASS}>
        {/* Card fantasma — o "+ Criar agente" tracejado, primeiro da grade
            (11/09), como o "+ Criar squad" da `AuthoredSquadShelf`: criar é a
            ação da tela, e só no cabeçalho ela ficava longe do acervo que ela
            estende. Mesma pele (`dashed` do DS) e mesma medida dos vizinhos
            (`h-full`, `rounded-lg` do AgentCard); com a categoria vazia ele
            fica sozinho na grade, que é o convite certo. Na aba de personas
            não há card: persona nasce em /personas. */}
        {onCreate && !ehPersona && (
          <Button
            variant="dashed"
            onClick={onCreate}
            className={cn("h-full min-h-[150px] flex-col gap-1.5 rounded-lg", "[&_svg]:size-5")}
          >
            <Plus />
            {agentTab === "agent-stakeholder" ? "Criar stakeholder" : "Criar agente"}
          </Button>
        )}
        {orquestrador && (
          <OrchestratorAgentCard
            titulo={orquestrador.titulo}
            onClick={() => onSelect({ kind: "orchestrator" })}
          />
        )}
        {participantes.map((item) =>
          item.kind === "agent" ? (
            <AgentCard
              key={item.key}
              expert={item.expert}
              onClick={() => onSelect({ kind: "expert", expertId: item.expert.id })}
              selecao={
                selecao
                  ? {
                      marcado: selecao.marcados.has(item.expert.id),
                      onChange: (v) => selecao.onToggle(item.expert.id, v),
                    }
                  : undefined
              }
            />
          ) : (
            <PersonaAgentCard
              key={item.key}
              persona={item.persona}
              onClick={() =>
                onSelect({
                  kind: "persona-user",
                  personaGroupId: item.persona.group.id,
                  userId: item.persona.user.id,
                })
              }
            />
          ),
        )}
      </div>
      {rodape}
    </>
  );
}

/** O valor da aba "Todos". Um slug de grupo nunca é `*`, então não colide. */
const TODOS_OS_GRUPOS = "*";

/**
 * A barra de grupos da aba Personas: `Todos` e um botão por grupo de /personas.
 *
 * É o `Tabs` do DS na variante `ghost` (a "button" de antes da v2), não a
 * sublinhada do cabeçalho: ela é o segundo nível, dentro da aba Personas, e
 * duas barras sublinhadas empilhadas se leriam como o mesmo eixo. `overflow`
 * em scroll porque os nomes dos grupos são longos e a lista cresce com
 * /personas.
 */
function PersonaGroupTabs({
  grupos,
  value,
  onChange,
}: {
  grupos: readonly PersonaGroup[];
  /** `null` = Todos. */
  value: string | null;
  onChange: (grupoId: string | null) => void;
}) {
  return (
    <Tabs
      value={value ?? TODOS_OS_GRUPOS}
      onValueChange={(v) => onChange(v === TODOS_OS_GRUPOS ? null : v)}
    >
      <TabsList variant="ghost" size="xs" overflow="scroll" aria-label="Grupo de personas">
        <TabsTrigger value={TODOS_OS_GRUPOS}>Todos</TabsTrigger>
        {grupos.map((grupo) => (
          <TabsTrigger key={grupo.id} value={grupo.id}>
            {grupo.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

function EmptyTab({ children }: { children: ReactNode }) {
  return (
    <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
  );
}
