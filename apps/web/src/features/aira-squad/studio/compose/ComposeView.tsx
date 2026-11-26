import { Fragment, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  Archive,
  ArrowLeft,
  BookMarked,
  Building2,
  LayoutTemplate,
  Menu,
  Plus,
  RotateCcw,
  Trash2,
  TrendingUpDown,
  Zap,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Switcher,
  SwitcherContent,
  SwitcherItem,
  SwitcherSeparator,
  SwitcherTrigger,
} from "@aira/ui/components/switcher";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { Astroid } from "@/components/icons/astroid";
import { OpenSidebarButton } from "@/components/shared/OpenSidebarButton";
import { useConfirm } from "@/hooks/use-confirm";
import { slugify } from "@/lib/slugify";
import { CanvasHeaderFrame, CanvasShell } from "../../components/CanvasShell";
import { AgentsExplorer } from "../../components/AgentsExplorer";
import {
  orquestradorCasaComBusca,
  type OrquestradorDoSquad,
} from "../../components/OrchestratorPreview";
import { CarregarMaisAoRolar } from "../../components/CarregarMaisAoRolar";
/* Cópia local do explorador: a versão de `features/knowledge` não aceita
   `corpusDocs`/`corpusFolders`/`header`, e atualizá-la mudaria a tela
   Conhecimento que já está no ar. Ver `../knowledge/LEIA-ME.md`. */
import { KnowledgeExplorer } from "../knowledge/KnowledgeExplorer";
import { StudioClientSwitcher } from "./StudioClientSwitcher";
import { ColunaDoSquad } from "./SquadAberto";
import { ClientTabView } from "../client/ClientTabView";
import { GESTO_DO_WORKFLOWS } from "../client/ProcessoEmGrade";
import { useClienteDoStudio } from "../lib/cliente-do-studio";
import { ArvoreDeSquads, acoesDoSquad, type GestosDoSquad } from "../shelf/ArvoreDeSquads";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { useIsMJV } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import { MethodShelf } from "../shelf/MethodShelf";
import { AuthoredSquadShelf } from "../shelf/AuthoredSquadShelf";
import {
  EntregavelNaPagina,
  ProcessosDoSquad,
  rotuloDaVista,
  type VistaDoSquad,
} from "../shelf/VistasDoSquad";
import { SquadExplorerBody } from "../../components/SquadExplorerModal";
import { isInternalAudience, isVisibleTo } from "@/lib/audience";
import { DEFAULT_SHELF_FILTERS } from "../lib/use-studio-squads";
import { useStudioSquadsV3 } from "../lib/use-studio-squads-v3";
import { audienceForDisplay, engineSlugOfSquad } from "../../lib/filter-squads";
import { useSquadAudience } from "../../lib/use-squad-audience";
import { useDuplicateSquad } from "../lib/use-duplicate-squad";
import { useCanCreateSquad, useCanCurateLibrary } from "@/providers/app-role";
import { useStudioDossiers } from "../lib/use-studio-dossiers";
import { useAgentRepertoire } from "../../lib/agent-repertoire";
// import { useCorpusDossiers } from "../lib/use-corpus-dossiers"; // Entender melhor a aplicação disso
import {
  DEFAULT_AGENT_TAB,
  DEFAULT_SQUAD_TAB,
  SQUAD_ARCHIVED_TAB,
  SQUAD_TABS,
  agentKindToCreate,
  squadLifecycleOfTab,
} from "../../library/library-nav";
import { AgentKindTabs } from "../../library/AgentKindTabs";
import { LibrarySectionHeader } from "../../library/LibrarySectionHeader";
import { SectionTabs } from "../../library/SectionTabs";
import { agenteParaExpert, personaParaMembro } from "../lib/participant-to-vitrine";
import { usePersonasDoGrupo } from "../lib/use-personas-do-grupo";
import { useStudioParticipants } from "../lib/use-studio-participants";
import { useStudioPersonaGroups } from "../lib/use-studio-persona-groups";
import type { AgentsTab, Expert, ExplorerSelection, SquadsTab } from "../../types";
import { loadStudioCorpus } from "../lib/studio-fixture";
import {
  agenteVisivel,
  freeAgentSlug,
  semArquivados,
  soArquivados,
  squadBySlug,
  squadsUsingRecipe,
  useStudioStore,
} from "../lib/studio-store";
import { type SquadDoArquivo, useArquivoDeSquads } from "../lib/use-arquivo-de-squads";
import {
  type RecusaPorUso,
  type ResultadoDoArquivo,
  useArquivoDeAgentes,
} from "../lib/use-arquivo-de-agentes";
import { comPerspectiva, perspectivaDoAgente } from "../lib/agent-persona";
import {
  studioAgentToExpert,
  studioAgentsToExperts,
  studioSquadToExpertSquad,
} from "../lib/studio-to-vitrine";
import { useStudioDraft } from "../lib/use-studio-draft";
import { useStudioAgents } from "../lib/use-studio-agents";
import { useRecursosDaAba } from "../lib/recursos-da-aba";
import { corpoDoAgente } from "../lib/agent-ficha-v3";
import type { Bloqueador } from "../lib/agents-api";
import { useEstanteDeMetodos } from "../lib/use-studio-methods";
import { useSquadDoBanco } from "../lib/use-squad-do-banco";
import { persistirSquadNovo as persistirSquadNovoV3 } from "../lib/criar-squad-v3";
import {
  despublicarSquad,
  erroDaDespublicacao,
  erroDaPublicacao,
  publicarSquad,
} from "../lib/studio-api";
import {
  fichaDaTela,
  mesaParaFicha,
  salvarEntregavelV3,
  salvarFasesV3,
  salvarMesaV3,
  salvarSobreV3,
  salvarSquadDaTelaV3,
  type MesaV3,
  type SobreV3,
} from "../lib/salvar-fases-v3";
import { faseParaFicha, type FaseV3 } from "../lib/squad-ficha-v3";
import { templateDoSquad } from "../lib/templates";
import { layoutParaOBanco } from "../lib/deliverable-tabs";
import { facesByRole } from "./page/phase-module";
import { useAuth } from "@/providers/AuthProvider";
import { anchorForFieldPath } from "../lib/field-anchor";
import type { Achado, PhaseSpec, StudioAgent, StudioRecipe, StudioSquad } from "../lib/studio-types";
import { StudioNotFound } from "../StudioNotFound";
import { aplicarArquivo, buildCorpusFiles } from "../lib/corpus-files";
import type { ComposeNodeId } from "./compose-tree";
import { CodeView } from "./CodeView";
import { WorkflowBand, type WorkflowView } from "./WorkflowBand";
import { PlanContent } from "../plan/PlanContent";
import { useEnsaioDoRoteiro, useProporRoteiroDeChat } from "../plan/use-propor-roteiro";
import {
  PLAN_NAV,
  blocoDoCampo,
  campoDoBloco,
  faseAbertaDoPlano,
  planBlockElementId,
  scrollToPlanBlock,
} from "../plan/plan-nav";
import { PlanOutline } from "../plan/PlanOutline";
import { entryPoints, fasesEmOrdem, planBlockStates } from "../plan/plan-summary";
import { DeliverableSummary } from "../deliverable/DeliverableSummary";
import { DeliverableView } from "../deliverable/DeliverableView";
import { ArtifactTree } from "@aira/ui/patterns/artifact-tree";
import { Moldura, Trilha, type Passo } from "../../components/Moldura";
import { plural } from "../../lib/readout";
import { RascunhoSujoProvider, useAvisaRascunho } from "../../lib/rascunho-sujo";
import { loadModulosCorpus } from "../lib/modulos";
import { useComponentesDoBanco } from "../lib/use-componentes-do-banco";
import { ValidationDialog } from "./ValidationDialog";
import { studioPath, studioTabOfSegment, type StudioTab } from "../studio-routes";

/**
 * ComposeView — o Squad Studio, na MESMA casca da sessão (`/canvas/:sessionId`):
 * `CanvasShell` com o header de 12 e o conteúdo da aba. Sem a coluna de chat
 * desde 2026-09-11 (usuário: "a IA não vai ter uso" aqui).
 *
 * O estúdio tem um SLOT de squad e uma ABA, e a URL diz os dois
 * (`studio-routes.ts`): `/canvas/studio/squads` é a aba Squads (a lista dos
 * autorados, onde clicar num card é abri-lo), `/canvas/studio/squads/:slug` é
 * a lista com o squad escolhido e `/canvas/studio/squads/:slug/workflow` o
 * Workflows dele. As bibliotecas existem com e sem squad; o
 * Workflows só com squad. Quem diz qual squad está aberto é o seletor do
 * header, com a contagem de squads do cliente ("3 squads") quando não há nenhum.
 *
 * Abas do header: Squads | Workflows | Agentes | Dossiês | Métodos | Entregável.
 * O Workflows tem duas VISTAS do mesmo rascunho, nas abas do topo da coluna
 * (`WorkflowBand`): o PLANO (cinco blocos) e o CODE (os dois arquivos do
 * corpus que o rascunho escreve). O Code foi aba do header até 2026-09-11 e
 * desceu: é uma leitura do plano, não uma biblioteca. O sumário lateral serve
 * às duas vistas: no plano desliza até o bloco, no Code acende as linhas do
 * bloco (`campoDoBloco` → `selection` → âncoras de `corpus-files.ts`).
 *
 * O canva (o grafo de nós do React Flow, `compose/page/ComposePage`) saiu da
 * v1 em 11/09 a pedido do usuário ("eu apagaria"). Era uma segunda vista do
 * mesmo rascunho, e cada decisão de tela era tomada duas vezes. Nada no
 * backend dependia dele: o que ele gravava são chaves do corpus (`ordinal`,
 * `leitura.anterior`, a ordem da mesa). O que só ele editava está na spec de
 * 2026-09-04, §9.7; o código volta com
 * `git checkout 0f06c610 -- apps/web/src/features/aira-squad/studio/compose/page`.
 *
 * Agentes, Dossiês e Métodos trazem cada uma o explorer da própria seção da
 * biblioteca, com a lateral de 260px que ele já monta. A SELEÇÃO
 * (`ComposeNodeId`) é do Code e do "Ir para o campo".
 *
 * O rascunho vive no useStudioDraft (F1/F2 no save); a validação é VIVA — o
 * socket e o índice acendem sem esperar clique em Salvar.
 */

/**
 * A fase nova nasce com `inject.dossier: 1` (usuário, 2026-09-10): agente sem
 * dossiê responde de memória. `leitura.dossie: 1` corta ao PRIMEIRO arquivo do
 * card de cada agente; AUSENTE é "tudo o que o card declara"
 * (`20-chaves/chaves-da-fase.md`, Leitura). A torneira de dossiê saiu do
 * painel no mesmo dia, então este `1` hoje não se vê nem se desfaz pela tela,
 * só pela aba Code. A decisão de mantê-lo ou voltar ao ausente está
 * registrada na spec de 2026-09-04, §9.2.
 *
 * `budget` volta a `null` (2026-09-15): o `200` fixo que saiu daqui em 10/09
 * era preferência, não medição, e não bate com o corpus — das 34 fases, só 4
 * declaram teto, e nenhuma usa 200 (os valores são 400, 500, 600, 1100). Vazio
 * cai no cálculo por primitiva, que É medido (`chaves-da-fase.md`, "um teto
 * dimensionado para 5 ensina o modelo a entregar 5", 2026-08-05): 40 palavras
 * por ideia em `parallel-diverge`, 800 em `synthesis`
 * (`runner._phase_word_cap`). Um número fixo por fase nova apertava ou
 * afrouxava esse cálculo sem motivo. Fase que já declara valor não é tocada.
 */
const SPEC_NOVA_FASE: Omit<PhaseSpec, "name"> = {
  primitive: "parallel-diverge",
  variant: null,
  participants: [],
  tasks: {},
  rounds: [],
  slots: {},
  gate: null,
  hitl: false,
  artifact: null,
  fields: null,
  inject: { dossier: 1, methods: null, record: null, direct: null, prior: [], lens: null },
  budget: null,
  units: null,
  unit: null,
  unitsFrom: null,
  consolidate: null,
  rationale: {},
  // Todos os métodos do repertório (MET-16): o mesmo default do servidor.
  injectMethods: null,
};

/* As abas `Plano · Code` e o sumário do Workflows começam na linha do logo do
   header (usuário, 14/09). O glifo do logo fica a 24px da borda: o `pl-4` do
   header mais metade da folga do botão `size-8` com ícone `size-4`. A coluna
   da `Moldura` já recua 12px (`px-3`); este é o resto. */
const NA_LINHA_DO_LOGO = "pl-3";

/** O que o seletor do header mostra para um squad: o nome, ou o slug enquanto
    o squad em branco não tem nome (um item sem texto não se escolhe). */
function nomeDoSquad(squad: { name: string; slug: string }): string {
  return squad.name.trim() || squad.slug;
}

/**
 * O squad aberto vem SÓ do banco (spec `studio-compor-via-v3`, 25/09): o compor
 * só monta depois que a ficha hidratou a loja. Não é detalhe de apresentação —
 * o rascunho (`useStudioDraft`) copia o squad da loja no primeiro render do
 * slug, e montar antes congelaria nele o squad da fixture.
 */
export function ComposeView() {
  const { slug } = useParams();
  const doBanco = useSquadDoBanco(slug);
  switch (doBanco.estado) {
    case "carregando":
      return (
        <p className="py-8 text-center text-small text-muted-foreground">Carregando squad…</p>
      );
    case "nao-encontrado":
      return <StudioNotFound kind="squad" />;
    case "erro":
      /* Sem cair na fixture (CV3-03): o squad mostrado é o do banco ou nenhum. */
      return (
        <p role="alert" className="py-8 text-center text-small text-destructive">
          Não foi possível carregar o squad · {doBanco.mensagem}
        </p>
      );
    default:
      /* Só o squad que veio do banco tem para onde gravar: o desta aba
         (`local`) nunca foi à v3, e o PUT daria 404. */
      return (
        <RascunhoSujoProvider>
          <ComposeViewDoSquad doBanco={doBanco.estado === "pronto"} />
        </RascunhoSujoProvider>
      );
  }
}

function ComposeViewDoSquad({ doBanco }: { doBanco: boolean }) {
  const { slug, tab: segmento } = useParams();
  const { accessToken } = useAuth();
  const navigate = useNavigate();
  const { state, dispatch } = useStudioStore();
  const draft = useStudioDraft(slug);
  /* F5, fechar a aba ou clicar na sidebar com o rascunho sujo: o navegador pergunta. */
  useAvisaRascunho(draft.dirty);
  /* O assistente do bloco 1: o motor, com o stub de reserva (23/09). */
  /* A Flint do bloco 5 (29/10): o roteiro de chat, com o token de quem autora. */
  const proporRoteiro = useProporRoteiroDeChat(slug ?? "");
  const ensaioDoRoteiro = useEnsaioDoRoteiro(slug ?? "");
  const confirm = useConfirm();
  const duplicar = useDuplicateSquad();
  /* A audiência tem DUAS fontes que não se conhecem: o rascunho da loja, quando
     o squad é uma cópia ainda fora do corpus, e o mapa da API, para o squad que
     já está no corpus. O rascunho vence — é o mais recente. A edição pela MJV é
     no squad ORIGINAL (a seção Clientes da ficha e o selo do header): dar
     acesso a um cliente não é duplicar (usuário, 22/09). */
  const { audienceOf, setAudience } = useSquadAudience();
  /* Criar e duplicar squad: só o mjv-admin (usuário, 16/09). Desde 23/09/2026 o
     estúdio inteiro também é só dele, então este gate coincide com o da rota —
     segue aqui porque responde outra pergunta (criar ≠ entrar). */
  const podeCriarSquad = useCanCreateSquad();

  /* A aba vem da URL (11/09): a sidebar e a ficha da biblioteca apontam para
     uma aba direto, e trocar de aba é navegação na mesma rota — o rascunho
     fica. Com slug, o segmento ausente é a lista e `workflow` o plano (26/09).
     Segmento que não é aba no slot cai por redirect (abaixo). */
  const abaDaUrl = studioTabOfSegment(slug, segmento);
  const tab: StudioTab = abaDaUrl ?? (slug ? "workflows" : "squads");
  /* Os acervos abaixo só saem quando uma aba que os mostra abre (27/10): a lista de
     squads não lia agentes, métodos, dossiês nem participantes, e pedia todos. */
  const liberado = useRecursosDaAba(tab, slug);
  /* Item que o repertório do agente mandou abrir na seção dona dele (o
     "Editar em Métodos"/"Editar em Dossiês"). A estante consome e devolve. */
  const [metodoPedido, setMetodoPedido] = useState<string | null>(null);
  const [dossiePedido, setDossiePedido] = useState<string | null>(null);

  /** Veio do lápis da mesa e ainda deve o caminho de volta ao plano. Não é o
      agente: é a ORIGEM, e por isso sobrevive a trocar de ficha na coluna. */
  const [voltaParaOPlano, setVoltaParaOPlano] = useState(false);
  const irParaAba = (proxima: StudioTab) => navigate(studioPath(slug ?? null, proxima));
  /* A aba escolhida NO HEADER é gesto próprio, e cancela a dívida da volta ao
     plano. As navegações de dentro do fluxo (o lápis da mesa, o "Editar em
     Métodos") usam `irParaAba` e a mantêm — senão, ir consertar o método do
     agente custaria o caminho de volta. */
  const trocarDeAba = (proxima: StudioTab) => {
    setVoltaParaOPlano(false);
    irParaAba(proxima);
  };
  /* A vista do Workflows é estado local, como o par `Plano · Canva` era:
     `?view=code` abre no Code (link direto), e depois disso a barra manda. */
  const [searchParams] = useSearchParams();
  const [vista, setVista] = useState<WorkflowView>(() =>
    searchParams.get("view") === "code" ? "code" : "plano",
  );
  /* Os controles do cabeçalho das seções da biblioteca, agora que ele existe
     também aqui: o tipo de agente e as buscas. Cada um é o MESMO estado que
     o `LibraryView` guarda — a diferença é só onde o cabeçalho mora. */
  const [agentTab, setAgentTab] = useState<AgentsTab>(DEFAULT_AGENT_TAB);
  const [agentQuery, setAgentQuery] = useState("");
  const [knowledgeQuery, setKnowledgeQuery] = useState("");
  const [methodQuery, setMethodQuery] = useState("");
  /* A lista de squads do Workflows sem squad: situação e busca, como na
     prateleira da biblioteca. */
  /* O cliente do seletor do header é do STUDIO (usuário, 15/10): só recorta a lista
     de squads e não mexe no cliente da plataforma (a combo da sidebar). Começa no
     cliente em que a MJV já está atuando, e daí em diante é independente. Fora do
     estado deste componente, que desmonta a cada troca de squad (`cliente-do-studio.tsx`). */
  const { currentTenantId: clienteDaPlataforma } = useTenant();
  const [clienteDoSeletor, setClienteDoSeletor] = useClienteDoStudio(clienteDaPlataforma);
  const { tenants: clientesDoSeletor } = useTenants();
  const nomeDoClienteDoSeletor = clienteDoSeletor
    ? (clientesDoSeletor.find((t) => t.id === clienteDoSeletor)?.name ?? null)
    : null;
  /* Sem aba própria do cliente desde 20/10: com um cliente escolhido, Todas, Ativas e
     Rascunhos já são os squads dele (abaixo, `baseDaColuna`). */
  const [squadTab, setSquadTab] = useState<SquadsTab>(DEFAULT_SQUAD_TAB);
  const [squadQuery, setSquadQuery] = useState("");
  /* "Criar squad" mora no header da aba Squads; o diálogo é da prateleira,
     que publica o gatilho neste ref (o mesmo arranjo da biblioteca). */
  const squadCreateRef = useRef<(() => void) | null>(null);
  /* Idem para "Criar método": o botão é do header da aba Métodos, o diálogo é da
     estante (`MethodShelf`), que publica o gatilho aqui. */
  const metodoCreateRef = useRef<(() => void) | null>(null);
  /* O bloco que a leitura do plano alcançou: é o que acende o sumário. */
  const [planoAberto, setPlanoAberto] = useState(PLAN_NAV[0].id);
  /* A fase escolhida no Processo — do galho da trilha E da fila do bloco 3,
     que desde 10/09 são a mesma escolha e por isso moram num estado só, aqui.
     Só o clique (de um lado ou do outro) a define: o scrollspy acende BLOCOS,
     e um slide inteiro não diz em qual fase o olho está. */
  const [faseAberta, setFaseAberta] = useState<string | null>(null);
  /* O nó aberto na árvore do Code, e o que o "Ir para o campo" aponta. */
  const [selection, setSelection] = useState<ComposeNodeId>("def:identity");
  const [validationOpen, setValidationOpen] = useState(false);
  /* O gravar do header no ar: o botão apaga até o banco responder. */
  const [gravando, setGravando] = useState(false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [addPhaseOpen, setAddPhaseOpen] = useState(false);
  const [novaFaseNome, setNovaFaseNome] = useState("");
  /* Seleção da aba Agentes — SEPARADA da `selection` do compor. As duas são
     "o que está aberto", mas em vocabulários que não se traduzem: `ComposeNodeId`
     endereça campo do rascunho, `ExplorerSelection` endereça agente, método ou
     artefato do corpus. Uma só faria a árvore de agentes tentar acender um nó
     que não existe nela. */
  const [agenteAberto, setAgenteAberto] = useState<ExplorerSelection | null>(null);
  /* O agente que a mesa mandou editar (11/09): a ficha dele abre já em
     edição, e Salvar ou Cancelar devolvem ao Workflows, no bloco Mesa. É o
     slug, e não um booleano, para a ficha de OUTRO agente, aberta pela
     árvore no meio do caminho, não nascer em edição também. */
  const [edicaoPedida, setEdicaoPedida] = useState<string | null>(null);
  /* O agente que "Criar agente" acabou de pôr na loja, em branco: a ficha
     abre em edição, e Cancelar o tira de volta (`agent/remove`). Salvar o
     confirma. */
  const [criacaoPendente, setCriacaoPendente] = useState<string | null>(null);
  /** O agente recém-criado, antes do `POST`. Ver `criarAgente` — e TD-3. */
  const [agenteEmBranco, setAgenteEmBranco] = useState<StudioAgent | null>(null);
  /** Quem impede um arquivamento — o corpo estruturado do 409 da v3 (`referenciado_por`). */
  const [bloqueio, setBloqueio] = useState<{ o_que: string; quem: Bloqueador[] } | null>(null);
  /**
   * O bloco do plano para onde rolar assim que ele EXISTIR.
   *
   * Era `window.setTimeout(…, 0)` nos dois chamadores, e funcionava enquanto quem pedia a
   * rolagem estava dentro de um manipulador de evento: ali o React descarrega o render
   * antes do próximo tique. Desde que o Salvar virou ida à rota, o pedido nasce na
   * continuação de uma promessa — fora do evento —, e aí o React agenda o render pelo
   * próprio escalonador (MessageChannel, um MACROtarefa). O `setTimeout(0)`, registrado
   * antes, ganha a corrida: a rolagem acontece com a aba ainda não montada e não rola
   * nada.
   *
   * Com estado + efeito a garantia deixa de ser de tempo e passa a ser de existência: o
   * efeito roda a cada render e só age quando o elemento está no documento.
   */
  const [rolarPara, setRolarPara] = useState<string | null>(null);
  useEffect(() => {
    if (!rolarPara) return;
    if (!document.getElementById(planBlockElementId(rolarPara))) return;
    scrollToPlanBlock(rolarPara);
    setRolarPara(null);
    /* SEM lista de dependências: o bloco aparece quando a árvore do plano monta, e isso
       não é um valor que dê para listar. O custo é um `getElementById` por render, e as
       duas guardas acima cortam antes disso em todo render que não tem rolagem pendente. */
  });

  /* Os agentes do BANCO (`GET /squad/v1/agents`, spec `studio-agentes-via-v3`,
     25/09) — no Studio não sai `/catalog/profiles` nem `/catalog/experts`. É o
     acervo inteiro, não o elenco deste squad: quem mostra o elenco é o bloco
     Mesa da aba Workflows. */
  const acervoDeAgentes = useStudioAgents(liberado.agentes);
  /* Falha ao carregar os agentes não é mesa vazia (22/10): a tela avisa uma vez, e a mesa
     e as listas que leem do acervo ficam explicadas. */
  useEffect(() => {
    if (!acervoDeAgentes.error) return;
    toast.error("Não foi possível carregar os agentes", {
      description: `${acervoDeAgentes.error} · a mesa e a aba Agentes podem aparecer vazias.`,
    });
  }, [acervoDeAgentes.error]);
  /* A ficha COMPLETA chega sob demanda: o resumo da lista não traz persona, repertório
     nem os campos que a tela não modela. Sem esta carga o Salvar não teria o `_cru` e
     recusaria — é o que torna o efeito parte do caminho de escrita, não um adorno.
     `carregarFicha` é estável (`useCallback`); o objeto do hook não seria. */
  const { carregarFicha, fichaDe, revisao: revisaoDoAcervo } = acervoDeAgentes;
  /* O arquivado não tem ficha na rota (`GET` só lê o ativo): a aba Arquivados mostra o
     resumo do arquivo, e pedir a ficha daria um 404 com toast. */
  const naAbaDeAgentesArquivados = agentTab === "agent-archived";
  /* `revisaoDoAcervo` nas deps: depois de um Salvar a ficha volta do servidor. Sem isso o
     card seguiria com os métodos de ANTES da gravação, e o `_cru` de uma versão atrás.
     Arquivar também sobe a revisão, e o arquivado não tem ficha (404 com toast): por isso
     a guarda do `agenteVisivel` — o arquivo o marca no store ANTES de recarregar. */
  const arquivoDoStore = {
    agentesArquivados: state.agentesArquivados,
    agentesExcluidos: state.agentesExcluidos,
  };
  const abertoSumiu =
    agenteAberto?.kind === "expert" && !agenteVisivel(arquivoDoStore, agenteAberto.expertId);
  useEffect(() => {
    if (agenteAberto?.kind !== "expert") return;
    if (agenteAberto.expertId === criacaoPendente) return;
    if (naAbaDeAgentesArquivados || abertoSumiu) return;
    void carregarFicha(agenteAberto.expertId);
  }, [
    agenteAberto,
    criacaoPendente,
    carregarFicha,
    naAbaDeAgentesArquivados,
    abertoSumiu,
    revisaoDoAcervo,
  ]);
  /**
   * A lista da aba é o BANCO, e nada além dele (ASM-01).
   *
   * Até aqui ela era uma costura de duas metades que não se conheciam: a vitrine da API
   * dava a lista, o reducer dava a escrita, e `comAutoriaDoCorpus` punha uma por cima da
   * outra porque a escrita não tinha rota (Trava 1). Ela tem agora. A loja não é mais uma
   * metade — ela É o que `GET /squad/v1/agents` devolveu, despachado por `agents/loaded`.
   *
   * Com isso somem, na mesma tacada, o `comAutoriaDoCorpus`, o filtro `daFixture` e o
   * conceito de "agente que só existe na loja": não há mais onde um agente existir sem o
   * banco saber.
   *
   * Desde 30/09 a GALERIA lê `GET /squad/v1/participants` (ver `participantes` abaixo), e a
   * loja fica com a ficha e com quem lê `state.agents`. As duas são o mesmo banco: o card
   * sai por `agenteDoCracha` nos dois caminhos.
   */
  /* Os métodos cadastrados, como a ficha os pede. Vêm do BANCO (ASM-12) — os compartilhados
     da MESMA resposta da estante (`GET /squad/v1/methods`), sem segunda chamada — e não
     mais da loja: o repertório é um vínculo para um card da biblioteca, e
     oferecer no seletor um método que só a fixture tem criaria vínculo pendurado em nada
     assim que a escrita do agente fosse para a rota. */
  /* A estante de métodos, carregada AQUI e não na aba: além da aba Métodos, as rubricas do
     quality gate (`QualityGateSection`) leem `state.methods`, e o despacho de
     `methods/loaded` precisa acontecer mesmo com a aba fechada. O catálogo do seletor sai da
     mesma resposta, então o método criado na aba aparece no seletor quando ela recarrega. */
  const estanteDeMetodos = useEstanteDeMetodos(liberado.metodos);
  const catalogoDeMetodos = useMemo(
    () => ({
      methods: estanteDeMetodos.catalogo,
      loading: estanteDeMetodos.loading,
      error: estanteDeMetodos.error,
    }),
    [estanteDeMetodos.catalogo, estanteDeMetodos.loading, estanteDeMetodos.error],
  );
  /* O que a Estrutura do entregável pode oferecer (29/10): o `gera` dos métodos como a
     estante o tem (o `generates` da rota, ou o da fixture enquanto a rota não o traz) e os
     componentes publicados no banco (`null` enquanto a rota não responde: nada filtrado). */
  const geraDosMetodos = useMemo(
    () =>
      Object.fromEntries(
        estanteDeMetodos.methods.flatMap((m) => (m.generates ? [[m.slug, m.generates] as const] : [])),
      ) as Record<string, string[]>,
    [estanteDeMetodos.methods],
  );
  const componentesDoBanco = useComponentesDoBanco();
  /**
   * A LISTA da aba vem de `GET /squad/v1/participants`: agentes e personas numa lista só,
   * recortada pelo escopo de quem chama (spec `squad-studio-participants`). Sem cliente, o
   * mjv-admin vê tudo; com cliente, os agentes compartilhados, os do cliente e as personas
   * dele.
   *
   * PAGINADA de 30 em 30, e o recorte é do servidor (spec
   * `api-ai-squad-v4-participants/pagination.md`): a sub-aba, a busca e o grupo de persona
   * vão na query, e a galeria pede a página seguinte ao rolar até o fim.
   *
   * O STORE continua sendo o de `useStudioAgents` e continua servindo o que não é a lista:
   * a ficha, o Salvar, o `perspectiveOf`, o plano e as prateleiras. A `revisao` dele é o que
   * faz a lista recarregar junto a cada escrita (DV-5). Sem ela, um agente recém-salvo
   * apareceria na ficha e não no card.
   */
  /* O grupo da barra da sub-aba Personas (`null` = Todos). Quem o escolhe é o explorer;
     daqui ele vira `group_id`. */
  const [grupoDePersona, setGrupoDePersona] = useState<string | null>(null);
  /* Agentes e personas também seguem o cliente do seletor do Studio (usuário, 15/10),
     não o da plataforma: o recorte é do servidor, pelo `x-customer-id`. */
  const gruposDePersona = useStudioPersonaGroups(clienteDoSeletor, liberado.gruposDePersona);
  const participantes = useStudioParticipants({
    tab: agentTab,
    q: agentQuery,
    groupId: grupoDePersona,
    revisao: acervoDeAgentes.revisao,
    cliente: clienteDoSeletor,
    ativo: liberado.participantes,
  });
  /* O agente em branco só entra enquanto a lista ainda não o tem: entre o `POST` que o
     grava e o `setAgenteEmBranco(null)`, a lista recarregada já traz o mesmo slug, e as
     duas cópias viravam duas linhas com a mesma `key` (uma delas presa no topo, pelo
     `rascunhoId`). Dedupe por id, e quem fica é a do banco. */
  /* O arquivo de agentes (porte do `a65fdb4`): as abas de autoria escondem os arquivados e
     os excluídos já, antes de a lista do servidor ser relida; a aba Arquivados lista os
     do arquivo, montados do resumo (a ficha completa do arquivado não tem rota). */
  const { agentesArquivados, agentesExcluidos } = state;
  /* Os métodos do agente vêm da FICHA (a lista não traz repertório): sem ela, a árvore e a
     ficha diziam "nenhum método" de um agente que tem — e o Salvar da ficha, que parte do
     que ela mostra, gravava o repertório vazio. */
  const agentesAtivos = useMemo(() => {
    /* A ficha já lida é a fonte mais fresca; sem ela, o agente do acervo. */
    const doAcervo = new Map(state.agents.map((a) => [a.slug, a]));
    const daLista = participantes.agentes
      .filter((a) => agenteVisivel({ agentesArquivados, agentesExcluidos }, a.slug))
      .map((a) =>
        agenteParaExpert(
          a,
          catalogoDeMetodos.methods,
          fichaDe(a.slug) ?? doAcervo.get(a.slug),
        ),
      );
    const rascunhoNaLista =
      agenteEmBranco !== null && daLista.some((a) => a.id === agenteEmBranco.slug);
    return agenteEmBranco && !rascunhoNaLista
      ? [...daLista, studioAgentToExpert(agenteEmBranco, catalogoDeMetodos.methods)]
      : daLista;
  }, [
    participantes.agentes,
    state.agents,
    agenteEmBranco,
    catalogoDeMetodos.methods,
    fichaDe,
    agentesArquivados,
    agentesExcluidos,
  ]);
  const agentesNoArquivo = useMemo(() => {
    const termo = agentQuery.trim().toLowerCase();
    return Object.values(agentesArquivados)
      .filter((a) => !termo || `${a.name} ${a.description}`.toLowerCase().includes(termo))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((a) =>
        studioAgentToExpert({
          slug: a.slug,
          name: a.name,
          archetype: "expert",
          description: a.description,
          model: null,
          persona: "",
          origin: "panel",
          tensions: [],
          methodBindings: [],
          dossierBindings: [],
        }),
      );
  }, [agentesArquivados, agentQuery]);
  const agentesDaAba = naAbaDeAgentesArquivados ? agentesNoArquivo : agentesAtivos;
  /* A busca da aba Agentes (2026-09-07) é do SERVIDOR desde a paginação (06/10): o texto vai
     como `q` (com debounce, dentro do hook), e a lista que chega já vem filtrada. Filtrar de
     novo aqui só esconderia o que a página seguinte ainda vai trazer. O agente em branco da
     criação é local e não passa por busca nenhuma: some-lo no meio da criação fecharia a
     ficha. */
  /* As personas vêm na lista, com a demografia do card (SSP-15). A barra de grupos sai de
     `/participants/groups` (o escopo inteiro, não as páginas carregadas), com "Todos". */
  const membrosDaLista = useMemo(
    () => participantes.personas.map(personaParaMembro),
    [participantes.personas],
  );
  /* O perfil COMPLETO chega no clique, pelo grupo da persona aberta (F4, SSP-16). Até lá a
     pré-visualização mostra o parcial da lista. A troca é aqui, no membro aberto, porque o
     explorer procura o perfil dentro de `personas` pelo par grupo + pessoa. */
  const grupoDaPersonaAberta =
    agenteAberto?.kind === "persona-user" ? agenteAberto.personaGroupId : null;
  const perfisDoGrupo = usePersonasDoGrupo(grupoDaPersonaAberta, clienteDoSeletor);
  const { perfil: perfilCompleto } = perfisDoGrupo;
  const personasDaAba = useMemo(() => {
    if (agenteAberto?.kind !== "persona-user") return membrosDaLista;
    const completo = perfilCompleto(agenteAberto.userId);
    if (!completo) return membrosDaLista;
    return membrosDaLista.map((m) =>
      m.group.id === agenteAberto.personaGroupId && m.user.id === agenteAberto.userId
        ? { ...m, user: completo }
        : m,
    );
  }, [membrosDaLista, agenteAberto, perfilCompleto]);
  /* A falha do perfil completo não apaga nada: a pré-visualização fica com o parcial, e o
     toast diz por que ela está incompleta. */
  useEffect(() => {
    if (perfisDoGrupo.error) {
      toast.error(`Não foi possível carregar o perfil completo: ${perfisDoGrupo.error}`);
    }
  }, [perfisDoGrupo.error]);
  /* O vazio da sub-aba Personas, em ordem de precedência. Só o ÚLTIMO caso é uma
     afirmação sobre o acervo; os dois primeiros dizem que ele ainda não respondeu, e é por
     isso que "Nenhuma persona sintética gerada ainda." não serve para eles (ASM-19).
     `undefined` deixa o explorer usar a frase dele. O "escolha um cliente" saiu: sem
     cliente o mjv-admin vê as personas de todos (D-3). */
  const vazioDePersonas = useMemo(() => {
    if (participantes.error) {
      return `Não foi possível carregar as personas: ${participantes.error}`;
    }
    if (participantes.loading) return "Carregando personas…";
    return undefined;
  }, [participantes.error, participantes.loading]);
  /* As abas Dossiês e Métodos são o explorer da biblioteca dentro do compor.
     Quem chega aqui já passou pelo guard de autoria, então o feed do corpus vem
     ligado — não há o fork por capability que o LibraryView faz. */
  /* O acervo de dossiês, carregado AQUI e não na aba: ele alimenta o elenco, a ficha
     do agente, o plano, o repertório e a validação — e todos os cinco montam fora da
     aba Dossiês. O despacho de `dossiers/loaded` acontece neste nível. */
  const acervoDeDossies = useStudioDossiers(liberado.dossies);
  /* Quem escreve no acervo de dossiês. Espelha `require_mjv_admin` das sete rotas de
     escrita — esconder o que a rota recusaria é o mínimo; quem barra de verdade é ela. */
  const podeCurarOAcervo = useCanCurateLibrary();
  const { agentsUsingDossier } = useAgentRepertoire();

  const { squad, recipe } = draft;
  /* O orquestrador na aba Agentes (spec `studio-orquestrador-na-aba-agentes`, 20/10). Ele
     não vem de `/participants` — é o título do squad, não agente do acervo —, então entra
     daqui: só com squad aberto, nas abas em que um especialista apareceria, e quando a
     busca casa com o título (sem acento nem caixa). O resumo só lê: o título se edita
     na Mesa. */
  const tituloDoOrquestrador = slug ? (squad?.orchestratorTitle.trim() ?? "") : "";
  const orquestradorNaAba: OrquestradorDoSquad | undefined =
    tituloDoOrquestrador &&
    (agentTab === "agent-all" || agentTab === "agent-expert") &&
    orquestradorCasaComBusca(tituloDoOrquestrador, agentQuery)
      ? { titulo: tituloDoOrquestrador }
      : undefined;
  /* O squad desta aba vai ao banco no primeiro gesto que grava (22/10): o `Continuar` de
     qualquer bloco ou o `Publicar`. Até aqui só o `Sugerir squad` o gravava, e o squad
     montado do zero nunca chegava ao banco — o Publicar prometia e recusava. Sem nome,
     pede o nome: é dele que sai o slug. Devolve o slug do banco, ou `null` (o toast já
     disse o motivo). */
  const garantirNoBanco = async (): Promise<string | null> => {
    if (!squad || !recipe) return null;
    if (doBanco) return squad.slug;
    if (!squad.name.trim()) {
      toast.error("Dê um nome ao squad antes de seguir", {
        description: "O nome fica no topo do plano, acima do Objetivo central. É dele que sai o endereço do squad.",
      });
      scrollToPlanBlock("sobre");
      return null;
    }
    const par = await persistirSquadNovo?.(squad, recipe);
    return par?.squad.slug ?? null;
  };
  /* As fases da tela no corpo do PUT, com os rostos da mesa (quem escreve sai deles). */
  const agentesPorSlug = useMemo(() => new Map(state.agents.map((a) => [a.slug, a])), [state.agents]);
  const fasesDaTela = (): FaseV3[] =>
    squad && recipe
      ? fasesEmOrdem(recipe).map((f) =>
          faseParaFicha(f, facesByRole(squad, agentesPorSlug), squad.orchestratorTitle),
        )
      : [];
  /* O `Continuar` do Processo grava as fases no squad da v3 (spec
     `studio-salvar-fases-v3`, 28/09). O erro vira toast aqui, e o plano fica
     no bloco; o sucesso não avisa nada — a faixa rolar é a confirmação. */
  const salvarProcesso =
    squad && recipe
      ? async (fases: FaseV3[]) => {
          const alvo = await garantirNoBanco();
          if (!alvo) return false;
          /* A mesa vai junto: quem trabalha em cada fase é escolhido entre os
             agentes da mesa (sugeridos pela LLM e os que o autor pôs), e a
             fase não pode chegar ao banco antes deles (usuário, 28/09). */
          const r = await salvarFasesV3(alvo, fases, accessToken, mesaParaFicha(squad, recipe));
          // `in`, e não `!r.ok`: sem `strictNullChecks` o booleano não estreita a união.
          if ("mensagem" in r) toast.error("Fases não salvas", { description: r.mensagem });
          return r.ok;
        }
      : undefined;
  /* O `Sugerir squad` do bloco Sobre grava decisão, objetivo, verdade e
     contexto no squad da v3 antes de sugerir (usuário, 28/09). */
  const salvarSobre =
    doBanco && squad
      ? async (sobre: SobreV3) => {
          const r = await salvarSobreV3(squad.slug, sobre, accessToken);
          if ("mensagem" in r) toast.error("Sobre não salvo", { description: r.mensagem });
          return r.ok;
        }
      : undefined;
  /* O squad desta aba vai ao banco no `Sugerir squad` (usuário, 07/10): POST com
     o que a pessoa informou, e o slug é o nome. A loja troca o slug provisório
     pelo aceito e a URL acompanha (replace) — o `useSquadDoBanco` o dá por
     `pronto` sem GET, então o compor não remonta no meio da sugestão. */
  const persistirSquadNovo = !doBanco
    ? async (atual: StudioSquad, receita: StudioRecipe) => {
        const r = await persistirSquadNovoV3(atual, receita, accessToken);
        if ("mensagem" in r) {
          toast.error("Squad não salvo", { description: r.mensagem });
          return null;
        }
        dispatch({
          type: "squad/persisted",
          deSlug: atual.slug,
          deRecipeSlug: receita.slug,
          squad: r.squad,
          recipe: r.recipe,
          versao: r.versao,
        });
        navigate(studioPath(r.squad.slug, "workflows"), { replace: true });
        /* A audiência que a loja deu ao squad (o cliente escolhido ao criar) vai ao banco
           junto (22/10): o POST não a leva, e o squad nascia Interno no banco enquanto a
           tela dizia "1 cliente". Falhar aqui não desfaz a criação: o `setAudience` já
           avisa por toast e o squad segue Interno. */
        if (atual.audience && !isInternalAudience(atual.audience)) {
          await setAudience(r.squad.slug, atual.audience);
        }
        return { squad: r.squad, recipe: r.recipe };
      }
    : undefined;
  /* O `Continuar` do bloco Agentes grava a mesa no squad da v3 (usuário, 28/09). */
  const salvarAgentes =
    squad && recipe
      ? async (mesa: MesaV3) => {
          const alvo = await garantirNoBanco();
          if (!alvo) return false;
          const r = await salvarMesaV3(alvo, mesa, accessToken);
          if ("mensagem" in r) toast.error("Agentes não salvos", { description: r.mensagem });
          return r.ok;
        }
      : undefined;
  /* O `Continuar` do bloco Entregável e o Salvar estrutura da aba Entregável (29/10)
     gravam o template e a estrutura do squad na v3 (22/10), pelo mesmo caminho. */
  const salvarEntregavel =
    squad && recipe
      ? async (template: string | null) => {
          const alvo = await garantirNoBanco();
          if (!alvo) return false;
          /* A estrutura vai junto (22/10; com nome e cabeçalho desde 29/10): a sala a desenha. */
          const r = await salvarEntregavelV3(
            alvo,
            template,
            accessToken,
            layoutParaOBanco(squad, template, loadModulosCorpus()),
          );
          if ("mensagem" in r) {
            toast.error("Estrutura não salva", { description: r.mensagem });
            return false;
          }
          /* Gravou: o toast é o retorno (29/10). O rascunho fica como está: um `draft.save()`
             aqui reporia no rascunho o squad do clique, apagando a edição feita enquanto o
             PUT voava, e marcaria como salvo o que só foi à loja. */
          toast.success("Estrutura salva");
          return true;
        }
      : undefined;
  /* A aba Entregável manda o template do rascunho; o bloco 4 manda o seu. */
  const salvarEstrutura =
    salvarEntregavel && squad && recipe
      ? () => salvarEntregavel(templateDoSquad(squad, recipe))
      : undefined;
  /* Os arquivos do corpus (vista Code) derivam do MESMO rascunho que a página —
     editar um campo reescreve o YAML na hora, e é o pin 17 valendo nos dois
     sentidos. */
  const arquivos = useMemo(
    () => (squad && recipe ? buildCorpusFiles(squad, recipe) : []),
    [squad, recipe],
  );

  /* O co-uso é do STORE, contra o processo do RASCUNHO: trocar de processo sem
     salvar já mostra quantos squads rodam o novo — o atual entra na conta pelo
     "+1" da faixa, não por estar gravado. */
  const outrosNoProcesso = useMemo(
    () =>
      squad
        ? squadsUsingRecipe(state, squad.recipeSlug)
            .filter((s) => s.slug !== squad.slug)
            .map((s) => ({ slug: s.slug, name: s.name }))
        : [],
    [state, squad],
  );
  /* As opções do select e do bloco 3. Uma receita VAZIA só entra se for a
     deste squad (a que "Montar do zero" criou), e entra como "Do zero": a
     lista trazia `squad-novo-2-receita · 0 fases` de todo squad em branco do
     acervo (2026-09-08), que ninguém tem por que escolher. A própria fica
     para a pessoa poder voltar ao do zero depois de experimentar um processo. */
  const opcoesDeProcesso = useMemo(() => {
    const propria = squad ? `${squad.slug}-receita` : null;
    return state.recipes
      .filter((r) => r.phases.length > 0 || r.slug === propria || r.slug === squad?.recipeSlug)
      .map((r) => ({
        slug: r.slug,
        name: r.phases.length === 0 && r.roles.length === 0 ? "Do zero" : r.name,
        phases: r.phases.length,
        usedBy: squadsUsingRecipe(state, r.slug).length,
      }));
  }, [state, squad]);

  /* O galho do Processo no sumário: as fases, na ordem. Só nome e id desde
     2026-09-10 — a árvore trazia sob cada fase que para com você um filho
     `Checkpoint`, e ele saiu junto com o bloco Pausas: quem MOSTRA a parada é
     a fila do bloco 3 (`PARTICIPATION_ICON`, a partir do `spec` da fase) e quem a
     decide é o painel da fase.

     ANTES do retorno do NotFound (2026-09-11). Morava depois dele, e o squad
     em branco, que chega ao primeiro render sem receita, rodava um hook a
     menos no primeiro render que no segundo ("Rendered more hooks than
     during the previous render"). */
  const fasesDoPlano = useMemo(
    () =>
      recipe
        ? entryPoints(recipe).map((ponto) => ({ phaseId: ponto.phaseId, name: ponto.name }))
        : [],
    [recipe],
  );

  /* Os squads da loja, pelo nome: a base da coluna da aba Squads. */
  const { arquivados: squadsNoArquivo, squadsExcluidos } = state;
  const squadsOrdenados = useMemo(
    () =>
      semArquivados(state.squads, { arquivados: squadsNoArquivo, squadsExcluidos }).sort((a, b) =>
        nomeDoSquad(a).localeCompare(nomeDoSquad(b), "pt-BR"),
      ),
    [state.squads, squadsNoArquivo, squadsExcluidos],
  );
  /* O arquivo (porte do `a65fdb4`): arquivar tira o squad da coluna, do seletor e da
     estante, e a aba Arquivados o devolve ou o exclui de vez. Só para quem autora. */
  const arquivo = useArquivoDeSquads(podeCriarSquad && liberado.squadsArquivados);
  const arquivoDeAgentes = useArquivoDeAgentes({
    ativo: podeCriarSquad && liberado.agentesArquivados,
    aoMudar: acervoDeAgentes.recarregar,
  });
  /* Os marcados na grade de squads (para arquivar ou excluir vários), por slug, com o
     que o arquivo precisa saber de cada um: a grade da v3 tem squads que a loja não tem. */
  const [marcados, setMarcados] = useState<Record<string, SquadDoArquivo>>({});
  const slugsMarcados = useMemo(() => new Set(Object.keys(marcados)), [marcados]);
  const alternarSquad = (alvo: SquadDoArquivo, marcado: boolean) =>
    setMarcados((atuais) => {
      const { [alvo.slug]: _fora, ...resto } = atuais;
      return marcado
        ? { ...resto, [alvo.slug]: { slug: alvo.slug, name: alvo.name, description: alvo.description } }
        : resto;
    });
  const tirarDosMarcados = (slugs: readonly string[]) =>
    setMarcados((atuais) =>
      Object.fromEntries(Object.entries(atuais).filter(([slug]) => !slugs.includes(slug))),
    );
  const [arquivadoAberto, setArquivadoAberto] = useState<string | null>(null);
  const [agentesMarcados, setAgentesMarcados] = useState<ReadonlySet<string>>(new Set());
  const alternarAgente = (id: string, marcado: boolean) =>
    setAgentesMarcados((atuais) => {
      const proximo = new Set(atuais);
      if (marcado) proximo.add(id);
      else proximo.delete(id);
      return proximo;
    });
  const tirarDosAgentesMarcados = (ids: readonly string[]) =>
    setAgentesMarcados((atuais) => new Set([...atuais].filter((id) => !ids.includes(id))));
  const squadsArquivados = useMemo(
    () => soArquivados(state.squads, squadsNoArquivo),
    [state.squads, squadsNoArquivo],
  );
  const isMjv = useIsMJV();
  const pastaDoCliente = isMjv && clienteDoSeletor ? clienteDoSeletor : null;
  /* A aba com o nome do cliente (23/09) saiu em 20/10 (usuário): com Todas recortada
     pelo cliente, ela a repetia. O nome dele segue no seletor do header. */
  const abasDeSquads = [
    ...SQUAD_TABS,
    /* Arquivados por último, e só para quem cria: arquivar é autoria. */
    ...(podeCriarSquad ? [SQUAD_ARCHIVED_TAB] : []),
  ];
  const naAbaDeArquivados = squadTab === "squad-archived";
  const arquivadoNaTela = naAbaDeArquivados
    ? (squadsArquivados.find((s) => s.slug === arquivadoAberto) ?? null)
    : null;

  /* A aba Squads recorta a coluna pela situação, como recorta a grade, e a
     trilha diz o recorte e o aberto ("7 squads / 2 ativas / Comitê de
     Crise"). O primeiro passo volta a Todas, e os dois primeiros soltam o
     squad aberto. */
  const situacao = squadLifecycleOfTab(squadTab);
  /* Com um cliente escolhido, Todas, Ativas e Rascunhos são só os squads que ele usa
     (usuário, 20/10; até então só a aba dele recortava): a audiência associa o cliente
     ou é "todos os clientes". A do rascunho vence a do mapa, como no selo. Em Visão
     geral, o acervo inteiro. O arquivo não se recorta: a lista dele é a de
     `squadsArquivados`, e a grade dos arquivados recebe `cliente` nulo. */
  const baseDaColuna =
    pastaDoCliente
      ? squadsOrdenados.filter((s) => isVisibleTo(s.audience ?? audienceOf(s.slug), pastaDoCliente))
      : squadsOrdenados;
  const squadsDaColuna = situacao ? baseDaColuna.filter((s) => s.lifecycle === situacao) : baseDaColuna;
  /* A trilha conta o que a grade mostra: a estante do banco (`/squad/v1/squads`, rascunhos
     inclusos), recortada pelo cliente como a grade recorta. A loja só tem os publicados, e a
     contagem dela dizia "2 squads" sobre uma grade de oito cards (01/11). A mesma URL da
     grade: o `useFetch` não repete a leitura. */
  const estante = useStudioSquadsV3(DEFAULT_SHELF_FILTERS, podeCriarSquad);
  const daEstante = pastaDoCliente
    ? estante.squads.filter((s) =>
        isVisibleTo(state.squads.find((x) => x.slug === s.slug)?.audience ?? audienceOf(s.slug), pastaDoCliente),
      )
    : estante.squads;
  const contaDaGrade = podeCriarSquad && !estante.loading && !estante.error;
  const totalDaColuna = contaDaGrade ? daEstante.length : baseDaColuna.length;
  const totalDaSituacao = situacao
    ? contaDaGrade
      ? daEstante.filter((s) => s.lifecycle === situacao).length
      : squadsDaColuna.length
    : 0;
  const soltarSquad = () => {
    if (slug) void trocarDeSquad(null);
  };
  /* Trocar de aba recorta a lista e devolve os cards do recorte: o aberto
     sai, como no `handleAgentTab` da biblioteca. Até 16/09 a lista trocava e
     a ficha ficava à direita, de um squad ou agente que a lista podia nem
     mostrar mais (um rascunho aberto na aba Ativas). */
  const trocarAbaDeSquads = (tab: SquadsTab) => {
    setSquadTab(tab);
    setArquivadoAberto(null);
    setMarcados({});
    soltarSquad();
  };
  const trocarAbaDeAgentes = (tab: AgentsTab) => {
    setAgentTab(tab);
    setAgenteAberto(null);
    setAgentesMarcados(new Set());
  };
  /* A vista do squad aberto, que a coluna do segundo nível escolhe (Squad · Processos ·
     Entregável, as da aba do cliente, 23/10). Trocar de squad volta à ficha. */
  const [vistaDoSquad, setVistaDoSquad] = useState<VistaDoSquad>("squad");
  useEffect(() => setVistaDoSquad("squad"), [slug]);
  const trilhaDeSquads: Passo[] = [
    {
      rotulo: plural(totalDaColuna, "squad", "squads"),
      onClick: () => trocarAbaDeSquads(DEFAULT_SQUAD_TAB),
    },
  ];
  if (situacao) {
    const n = totalDaSituacao;
    trilhaDeSquads.push({
      rotulo: situacao === "published" ? plural(n, "ativa", "ativas") : plural(n, "rascunho", "rascunhos"),
      onClick: soltarSquad,
    });
  }
  if (naAbaDeArquivados) {
    trilhaDeSquads.push({
      rotulo: plural(squadsArquivados.length, "arquivado", "arquivados"),
      onClick: () => setArquivadoAberto(null),
    });
    if (arquivadoNaTela) trilhaDeSquads.push({ rotulo: nomeDoSquad(arquivadoNaTela) });
  }
  if (squad && vistaDoSquad !== "squad") {
    trilhaDeSquads.push(
      { rotulo: nomeDoSquad(squad), onClick: () => setVistaDoSquad("squad") },
      { rotulo: rotuloDaVista(vistaDoSquad) },
    );
  } else if (squad) {
    trilhaDeSquads.push({ rotulo: nomeDoSquad(squad) });
  }

  /* Só o squad do corpus tem a audiência do mapa da API; a cópia em rascunho guarda a
     dela na loja. "Todos os clientes" lista todos os do seletor. */
  const audienciaDoSquad = squad ? (squad.audience ?? audienceOf(squad.slug)) : undefined;
  const clientesDoSquad = useMemo(() => {
    if (!audienciaDoSquad) return [];
    const ids = audienciaDoSquad.allClients
      ? clientesDoSeletor.map((t) => t.id)
      : (audienciaDoSquad.tenantIds ?? []);
    return ids.map((id) => {
      const t = clientesDoSeletor.find((c) => c.id === id);
      return { id, name: t?.name ?? id, avatar_url: t?.avatar_url };
    });
  }, [audienciaDoSquad, clientesDoSeletor]);

  /* A ficha do squad aberto, para a aba Squads (usuário, 11/09: "coloque na
     área do preview o conteúdo que aparece no dialog"): a MESMA ficha da
     biblioteca, com a receita para o resumo dizer entregável e processo, e
     os agentes da loja para resolver a mesa. */
  const fichaDoSquad = useMemo(() => {
    if (!squad) return null;
    return studioSquadToExpertSquad(squad, recipe);
  }, [squad, recipe]);
  /* O entregável desenhado (o bloco 4 do Workflows): o card da ficha o abre num
     diálogo, e a vista Entregável o mostra na página. */
  const entregavelDesenhado =
    squad && recipe ? (
      <DeliverableSummary squad={squad} recipe={recipe} corpus={loadModulosCorpus()} />
    ) : undefined;
  const expertsDaLoja = useMemo(() => studioAgentsToExperts(state.agents), [state.agents]);

  /* Ctrl+Z / Ctrl+Shift+Z (⌘ no Mac) andam no anel do rascunho. Moravam no
     canva (`ComposePage`) e vieram para cá quando ele saiu, em 11/09: sem
     isto o plano ficava sem desfazer. Só nas abas que escrevem no rascunho
     (Workflows e Entregável); dentro de campo de texto o desfazer é o do
     navegador. */
  const { undo, redo } = draft;
  const desfazerVale = tab === "workflows" || tab === "deliverable";
  useEffect(() => {
    if (!desfazerVale) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "z") return;
      const alvo = e.target as HTMLElement | null;
      if (
        alvo &&
        (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [desfazerVale, undo, redo]);

  /* Slug que a loja não tem: o NotFound explica o regime (o rascunho não
     sobrevive a F5). Sem slug não há o que não achar — é o estúdio sem squad. */
  /* O arquivado não se abre nem se edita pela URL (um favorito, o Voltar do navegador):
     ele mora na aba Arquivados, onde se restaura ou se exclui. */
  if (slug && (slug in squadsNoArquivo || slug in squadsExcluidos)) {
    return <Navigate to={studioPath(null)} replace />;
  }
  if (slug && (!squad || !recipe)) return <StudioNotFound kind="squad" />;
  /* Segmento que não é aba no slot, ou o Workflows sem squad (é o plano de UM
     squad): redirect, para a URL não mentir sobre o que se vê. A lista antiga
     com squad (`/squads/:slug/squads`, até 26/09) vai para a nova, e o resto
     para o destino natural do slot. */
  if (abaDaUrl === null || (!squad && tab === "workflows")) {
    const destino = slug && segmento === "squads" ? studioPath(slug, "squads") : studioPath(slug ?? null);
    return <Navigate to={destino} replace />;
  }

  /* Trocar de squad pelo seletor do header. O rascunho é local e não
     sobrevive à troca (Trava 1): sujo, pergunta antes. A aba fica: quem está
     em Agentes com um squad aberto continua em Agentes com o outro. */
  /* `false` quando a pessoa desiste no diálogo do rascunho sujo. */
  const trocarDeSquad = async (destino: string | null): Promise<boolean> => {
    if (destino === (slug ?? null)) return true;
    if (draft.dirty) {
      const ok = await confirm({
        title: "Trocar de squad?",
        description: "As alterações não salvas deste squad se perdem.",
        confirmLabel: "Trocar",
        tone: "destructive",
      });
      if (!ok) return false;
    }
    navigate(studioPath(destino, tab));
    return true;
  };

  /* Trocar o cliente do Studio solta o squad aberto, o agente aberto e o grupo de
     persona, que podem não ser do cliente novo: a lista dele é o lugar de escolher. */
  const trocarDeCliente = async (id: string | null) => {
    if (!(await trocarDeSquad(null))) return;
    setClienteDoSeletor(id);
    setAgenteAberto(null);
    setGrupoDePersona(null);
  };

  /* ── O arquivo de squads (porte do `a65fdb4` da flint-squads) ────────────────────
     Arquivar não pergunta: se desfaz na aba Arquivados. Excluir pergunta sempre, com a
     contagem: não se desfaz. */
  const confirmarExclusaoDeSquads = (n: number) =>
    confirm({
      title: n === 1 ? "Excluir este squad?" : `Excluir ${n} squads?`,
      description:
        n === 1
          ? "O squad sai do acervo de vez, com o processo e a mesa, e não pode ser recuperado."
          : "Os squads saem do acervo de vez, com o processo e a mesa, e não podem ser recuperados.",
      confirmLabel: n === 1 ? "Excluir squad" : `Excluir ${n} squads`,
      tone: "destructive",
    });
  const doSquad = (s: StudioSquad): SquadDoArquivo => ({
    slug: s.slug,
    name: nomeDoSquad(s),
    description: s.description,
  });
  /* O squad aberto sai da tela junto, porque a coluna e o seletor já não o mostram. */
  const arquivarSquad = async (alvo: StudioSquad) => {
    const ok = await arquivo.arquivar(doSquad(alvo));
    if (ok && slug === alvo.slug) navigate(studioPath(null, tab), { replace: true });
  };
  const marcadosDoAcervo = Object.values(marcados);
  const arquivarMarcados = async () => {
    tirarDosMarcados(await arquivo.arquivarVarios(marcadosDoAcervo));
  };
  const excluirDoAcervo = async (alvos: readonly SquadDoArquivo[]) => {
    if (alvos.length === 0 || !(await confirmarExclusaoDeSquads(alvos.length))) return [];
    const feitos = await arquivo.excluirDoAcervo(alvos);
    tirarDosMarcados(feitos);
    return feitos;
  };
  /* Da ficha: excluído, o squad sai da tela e a grade volta. */
  const excluirAberto = async (alvo: StudioSquad) => {
    const feitos = await excluirDoAcervo([doSquad(alvo)]);
    if (feitos.includes(alvo.slug)) navigate(studioPath(null, tab), { replace: true });
  };
  const excluirArquivados = async (pedidos: readonly string[]) => {
    /* Só o que ainda está no arquivo: um marcado pode ter sido restaurado pela ficha, e a
       contagem do diálogo tem de ser a que de fato sai. */
    const slugs = pedidos.filter((s) => s in squadsNoArquivo);
    if (slugs.length === 0 || !(await confirmarExclusaoDeSquads(slugs.length))) return;
    const feitos = await arquivo.excluirArquivados(slugs);
    tirarDosMarcados(feitos);
    if (arquivadoAberto && feitos.includes(arquivadoAberto)) setArquivadoAberto(null);
  };

  /* Os gestos do ⋮ da coluna na seção Squads da aba do cliente: os mesmos da aba
     Squads, e só para quem cria squad. */
  const gestosDoSquad: GestosDoSquad | undefined = podeCriarSquad
    ? {
        arquivar: (s) => void arquivarSquad(s),
        excluir: (s) => void excluirAberto(s),
        arquivarVarios: (alvos) => arquivo.arquivarVarios(alvos.map(doSquad)),
        excluirVarios: (alvos) => excluirDoAcervo(alvos.map(doSquad)),
        ocupado: arquivo.ocupado,
      }
    : undefined;

  /* ── O arquivo de agentes ─────────────────────────────────────────────────────── */
  const fecharSeSaiu = (ids: readonly string[]) => {
    setAgenteAberto((atual) =>
      atual?.kind === "expert" && ids.includes(atual.expertId) ? null : atual,
    );
  };
  /* A recusa por uso de UM agente vira o diálogo que nomeia os squads; a de vários, um
     toast por agente (o diálogo mostra um só). */
  const avisarRecusas = (recusas: readonly RecusaPorUso[]) => {
    if (recusas.length === 1) {
      setBloqueio({ o_que: recusas[0].agente.name, quem: recusas[0].quem });
      return;
    }
    for (const r of recusas) {
      toast.error(
        `${r.agente.name} está no elenco de ${r.quem.map((b) => b.name).join(", ")}. Tire-o do squad antes.`,
      );
    }
  };
  const aposArquivo = ({ feitos, recusas }: ResultadoDoArquivo) => {
    tirarDosAgentesMarcados(feitos);
    fecharSeSaiu(feitos);
    avisarRecusas(recusas);
  };
  const doAgente = (e: Expert) => ({ slug: e.id, name: e.name, description: e.description });
  const arquivarAgentes = async (alvos: readonly Expert[]) => {
    if (alvos.length === 0) return;
    aposArquivo(await arquivoDeAgentes.arquivar(alvos.map(doAgente)));
  };
  const confirmarExclusaoDeAgentes = (n: number) =>
    confirm({
      title: n === 1 ? "Excluir este agente?" : `Excluir ${n} agentes?`,
      description:
        n === 1
          ? "O agente sai do acervo de vez e não pode ser recuperado."
          : "Os agentes saem do acervo de vez e não podem ser recuperados.",
      confirmLabel: n === 1 ? "Excluir agente" : `Excluir ${n} agentes`,
      tone: "destructive",
    });
  const excluirAgentes = async (alvos: readonly Expert[]) => {
    if (alvos.length === 0 || !(await confirmarExclusaoDeAgentes(alvos.length))) return;
    aposArquivo(await arquivoDeAgentes.excluirDoAcervo(alvos.map(doAgente)));
  };
  const excluirAgentesArquivados = async (ids: readonly string[]) => {
    const alvos = ids.filter((id) => id in agentesArquivados);
    if (alvos.length === 0 || !(await confirmarExclusaoDeAgentes(alvos.length))) return;
    const feitos = await arquivoDeAgentes.excluirArquivados(alvos);
    tirarDosAgentesMarcados(feitos);
    fecharSeSaiu(feitos);
  };
  const agentesMarcadosNaLista = agentesDaAba.filter((a) => agentesMarcados.has(a.id));


  /* Índice do PLANO: desliza até o slide do bloco. Quem ACENDE o item não é
     este clique — é o scrollspy do `PlanContent`, que reporta em que slide a
     leitura parou. Marcar aqui também faria o índice mentir se o snap parasse
     em outro lugar. O plano é uma faixa de slides desde 09/09, não um canvas:
     "ir até" é rolagem mesmo, e não `fitView`. */
  const irParaBlocoDoPlano = (id: string) => {
    scrollToPlanBlock(id);
  };

  /* Clicar numa fase (ou no checkpoint dela) leva ao slide do Processo, que é
     onde ela se lê e se edita. Não há destino mais fino: com um bloco por
     tela, "ir até a fase 3" e "ir até o Processo" são o mesmo movimento. */
  const irParaFaseDoPlano = (phaseId: string) => {
    setFaseAberta(phaseId);
    scrollToPlanBlock("processo");
  };

  /* O squad da tela inteiro no banco (`fichaDaTela`), e antes o próprio squad, se ainda é
     só desta aba. Devolve o slug do banco, ou `null` (o toast já disse o motivo). */
  const gravarNoBanco = async (): Promise<string | null> => {
    if (!squad || !recipe) return null;
    const alvo = await garantirNoBanco();
    if (!alvo) return null;
    const gravado = await salvarSquadDaTelaV3(
      alvo,
      fichaDaTela(
        squad,
        recipe,
        fasesDaTela(),
        templateDoSquad(squad, recipe),
        layoutParaOBanco(squad, templateDoSquad(squad, recipe), loadModulosCorpus()),
      ),
      accessToken,
    );
    if ("mensagem" in gravado) {
      toast.error("Squad não salvo", { description: gravado.mensagem });
      return null;
    }
    return alvo;
  };

  /* O gravar do header segue o pipeline (21/10), e não o ciclo de vida: com
     campo obrigatório em branco é Salvar rascunho, que grava mesmo assim e deixa (ou
     devolve) o squad em Rascunho, porque pipeline que não roda não fica no ar; rodável é
     Salvar squad, que grava e põe no ar, ativo ou não. Sai o Publicar com diálogo e o
     Despublicar: eram outros botões para o mesmo gesto.

     No v4 o `PUT` sobre um squad ativo já grava uma versão publicada, e sobre um rascunho
     reescreve o rascunho: por isso só o rascunho precisa do `publish` depois. */
  const salvarSquad = async () => {
    if (!squad || !recipe || gravando) return;
    if (draft.dirty && draft.save().blocked) {
      setValidationOpen(true);
      return;
    }
    setGravando(true);
    try {
      const alvo = await gravarNoBanco();
      if (!alvo) return;
      if (!publicado) {
        try {
          await publicarSquad(alvo, accessToken);
        } catch (e) {
          toast.error("Squad não publicado", { description: erroDaPublicacao(e) });
          return;
        }
      }
      dispatch({
        type: "squad/publish",
        slug: alvo,
        revision: {
          corpusHash: loadStudioCorpus()._generated.corpusHash,
          createdAt: new Date().toISOString(),
          fileCount: 0,
          note: "publicada do painel",
        },
      });
      toast.success("Squad salvo", {
        description: publicado
          ? "A versão nova já está no ar."
          : "O squad passa a Ativa e já roda nas sessões.",
      });
    } finally {
      setGravando(false);
    }
  };

  /* Com pendência o squad ativo despublica ANTES do `PUT`: sobre a versão ativa o `PUT`
     publicaria a versão com o campo em branco. Despublicado, ele reescreve o rascunho. */
  const salvarRascunho = async () => {
    if (!squad || !recipe || gravando) return;
    draft.saveDraft();
    setGravando(true);
    try {
      if (publicado && doBanco) {
        try {
          await despublicarSquad(squad.slug, accessToken);
        } catch (e) {
          toast.error("Rascunho não salvo", { description: erroDaDespublicacao(e) });
          return;
        }
        dispatch({ type: "squad/unpublish", slug: squad.slug });
      }
      if (!(await gravarNoBanco())) return;
      toast.success("Rascunho salvo", {
        description: publicado
          ? "O squad saiu de Ativas até os campos obrigatórios estarem preenchidos."
          : "O squad roda quando os campos obrigatórios estiverem preenchidos.",
      });
    } finally {
      setGravando(false);
    }
  };

  /* "Ir para o campo" leva ao SLIDE do plano onde o campo mora, e à fase
     dele quando é uma (`blocoDoCampo`); era o `fitView` do canva até 11/09.
     A faixa só existe com a aba Workflows montada, então a rolagem espera o
     tique seguinte: trocar de aba e rolar no mesmo tique rolaria uma faixa
     que ainda não está na tela. */
  const irParaCampo = (achado: Achado) => {
    const no = anchorForFieldPath(achado.fieldPath);
    setSelection(no);
    const { bloco, fase } = blocoDoCampo(no);
    if (fase) setFaseAberta(fase);
    irParaAba("workflows");
    setVista("plano");
    setValidationOpen(false);
    setRolarPara(bloco);
  };

  /* "Editar agente" pela mesa: a aba Agentes, com a ficha daquele agente já
     em edição, na variante que o lista (stakeholder tem a própria). O caminho
     de volta é `terminouEdicao`.

     É AQUI que `voltaParaOPlano` nasce. O snapshot de 23/09 do aira-squad-mock
     introduziu esse estado e o botão "Voltar ao Workflows" mas removeu o lápis,
     que era o único chamador: lá ele só recebe `false`, em três pontos, então o
     botão nunca aparece e `terminouEdicao` sai no primeiro `if`. Mantendo o
     lápis, a volta que o snapshot desenhou passa a existir de fato. */
  const editarAgentePelaMesa = (agentSlug: string) => {
    const agente = agentesDaAba.find((a) => a.id === agentSlug);
    setAgentTab(agente?.kind === "stakeholder" ? "agent-stakeholder" : "agent-expert");
    setAgentQuery("");
    setAgenteAberto({ kind: "expert", expertId: agentSlug });
    setEdicaoPedida(agentSlug);
    setVoltaParaOPlano(true);
    irParaAba("agents");
  };

  const terminouEdicao = (agentSlug: string, salvou: boolean) => {
    if (criacaoPendente === agentSlug) {
      setCriacaoPendente(null);
      /* Desistiu: o agente em branco só existia aqui, então some daqui. Nada a desfazer
         no banco — ele nunca chegou lá (TD-3). */
      if (!salvou) {
        setAgenteEmBranco(null);
        setAgenteAberto(null);
      }
      return;
    }
    /* A volta pertence à ORIGEM, não ao agente (21/09). Era `edicaoPedida
       !== agentSlug`, e a coluna da esquerda troca a ficha com um clique só
       (ver `AgentCard`): quem entrava pelo lápis de um agente e acabava
       salvando outro perdia o caminho de volta, com o "Agente salvo"
       aparecendo normalmente — o gesto dizia que tinha dado certo e a tela
       ficava na aba Agentes. */
    if (!voltaParaOPlano) return;
    voltarAoPlano();
  };

  /* A volta ao plano, num lugar só: o retorno automático de quem terminou a
     ficha e o botão do cabeçalho pousam no MESMO ponto. */
  function voltarAoPlano() {
    setVoltaParaOPlano(false);
    setEdicaoPedida(null);
    irParaAba("workflows");
    setVista("plano");
    /* A faixa do plano só existe com a aba montada — ver `rolarPara`. */
    setRolarPara("mesa");
  }

  /* O caminho de volta, enquanto ele existe (21/09). É NAVEGAÇÃO, não uma
     variante de salvar: o Salvar continua no pé da ficha, e este botão
     sobrevive a N gravações e ao desvio Agentes → Métodos → Dossiês. Sem
     origem não aparece — em `/canvas/studio/agents`, sem squad, não há para
     onde voltar. */
  const voltarAoWorkflow =
    voltaParaOPlano && squad ? (
      <Button variant="ghost" size="xs" onClick={voltarAoPlano}>
        <ArrowLeft />
        Voltar ao Workflows
      </Button>
    ) : null;

  /**
   * "Criar agente" na aba Agentes: o agente em branco nasce em ESTADO DO COMPONENTE, não
   * na loja (TD-3).
   *
   * A loja agora é o espelho do banco — `agents/loaded` a substitui inteira a cada
   * recarga. Um agente em branco despachado para lá seria apagado pela primeira recarga
   * que acontecesse antes de a pessoa salvar, e enquanto não fosse, seria a tela afirmando
   * a existência de algo que o banco não tem.
   *
   * Ele entra na lista pela concatenação em `agentesDaAba`, vive o tempo da ficha aberta e
   * some de um jeito ou de outro: pelo `POST` que o promove a identidade de verdade, ou
   * pelo Cancelar.
   *
   * O slug continua provisório porque quem o batiza é o nome que a pessoa escrever — e
   * `freeAgentSlug` evita colidir com o que já está no acervo.
   */
  const criarAgente = () => {
    const stakeholder = agentTab === "agent-stakeholder";
    const slug = freeAgentSlug(state, stakeholder ? "stakeholder-novo" : "agente-novo");
    setAgenteEmBranco({
      slug,
      name: stakeholder ? "Novo stakeholder" : "Novo agente",
      archetype: stakeholder ? "stakeholder" : "expert",
      description: "",
      model: null,
      persona: "",
      origin: "panel",
      tensions: [],
      methodBindings: [],
      dossierBindings: [],
    });
    setAgentQuery("");
    setAgenteAberto({ kind: "expert", expertId: slug });
    setCriacaoPendente(slug);
  };

  const removerFase = async (phaseId: string) => {
    if (!recipe) return;
    const fase = recipe.phases.find((p) => p.phaseId === phaseId);
    const ok = await confirm({
      title: "Remover esta fase?",
      description: `A fase "${fase?.spec.name || phaseId}" sai do processo ${recipe.slug} — e de todos os squads que o usam.`,
      confirmLabel: "Remover",
      tone: "destructive",
    });
    if (!ok) return;
    draft.setRecipe((r) => ({
      ...r,
      phases: r.phases.filter((p) => p.phaseId !== phaseId),
    }));
    setSelection("group:process");
  };

  /* O id NASCE do nome, sem campo (2026-09-10, fim do dia). O dialog pedia
     Nome e Id, com o id derivado do nome enquanto ninguém o tocasse: a mesma
     decisão em dois campos, e o segundo é endereço (o nome do arquivo em
     `fases/`), que a régua de 04/09 manda deixar na aba Code. Colisão vira
     sufixo numérico, como `uniqueSquadSlug` faz para o squad. */
  const idDaFaseNova = (nome: string, fases: readonly { phaseId: string }[]) => {
    const base = slugify(nome) || "fase";
    const emUso = new Set(fases.map((p) => p.phaseId));
    if (!emUso.has(base)) return base;
    let n = 2;
    while (emUso.has(`${base}-${n}`)) n += 1;
    return `${base}-${n}`;
  };

  const adicionarFase = () => {
    if (!recipe) return;
    const nome = novaFaseNome.trim();
    if (!nome) return;
    const id = idDaFaseNova(nome, recipe.phases);
    draft.setRecipe((r) => ({
      ...r,
      phases: [
        ...r.phases,
        {
          phaseId: id,
          ordinal: Math.max(-1, ...r.phases.map((p) => p.ordinal)) + 1,
          spec: { ...SPEC_NOVA_FASE, name: nome },
        },
      ],
    }));
    setAddPhaseOpen(false);
    setSelection(`phase:${id}`);
    /* A fila do bloco 3 abre na fase nova. */
    setFaseAberta(id);
    setNovaFaseNome("");
  };

  // O lifecycle vem do STORE, não do rascunho local: publicar grava lá, e o
  // badge tem de virar sem exigir um reset do rascunho.
  const lifecycle = squad ? (squadBySlug(state, squad.slug)?.lifecycle ?? squad.lifecycle) : null;
  const publicado = lifecycle === "published";

  /* O que impede publicar, e quantos são. `achados` é validação VIVA (memo do
     rascunho), então o botão apaga e acende conforme se digita — sem precisar
     de um "Salvar" para descobrir. */
  const bloqueado = draft.achados.blocked;
  const pendencias = draft.achados.achados.filter((a) => a.severity === "error").length;

  /* As abas do header, como no PC (21/10): a do cliente, quando há cliente no seletor do
     Studio, com o nome dele; depois Squad Studio (a lista dos autorados) e as quatro
     bibliotecas. Na aba do cliente só ela e a volta ao Squad Studio, porque as
     bibliotecas são do acervo da MJV e não do cliente. */
  const ABAS: { value: StudioTab; rotulo: string; Icone: ComponentType<{ className?: string }> }[] = [
    {
      value: "client",
      rotulo: nomeDoClienteDoSeletor ? `Squads do ${nomeDoClienteDoSeletor}` : "Squads do cliente",
      Icone: Building2,
    },
    { value: "squads", rotulo: "Squad Studio", Icone: Astroid },
    { value: "agents", rotulo: "Agentes", Icone: Zap },
    { value: "dossiers", rotulo: "Dossiês", Icone: BookMarked },
    { value: "methods", rotulo: "Métodos", Icone: TrendingUpDown },
    { value: "deliverable", rotulo: "Entregável", Icone: LayoutTemplate },
  ];
  const abasVisiveis = ABAS.filter((a) => {
    if (a.value === "client") return Boolean(clienteDoSeletor);
    return tab !== "client" || a.value === "squads";
  });
  const abaAberta = ABAS.find((a) => a.value === tab) ?? ABAS[1];

  return (
    <CanvasShell
      header={
        <CanvasHeaderFrame
          // Sem a linha sob a barra, a pedido do usuário (2026-09-11).
          borderless
          /* Não há chat no estúdio, e a moldura precisa saber: sem isto ela
             reserva à esquerda a largura da coluna de chat, com o vinco
             dela, e as abas saem do meio da barra (usuário, 11/09, com
             print do divisor solto). */
          chatCollapsed
          left={
            <>
              <OpenSidebarButton />
              {/* O cliente escolhido, antes do squad (usuário, 23/09): é o filtro
                  da lista de squads do Studio, e só dela — não troca o cliente da
                  sidebar (15/10). Sem cliente ele diz "Visão geral" (o acervo inteiro). */}
              <StudioClientSwitcher value={clienteDoSeletor} onChange={trocarDeCliente} />
              {/* O seletor de squad que morava aqui saiu (22/10, porte do FNKV
                  6e96cd229): ele listava a loja da aba, com os squads da fixture e
                  sem os do banco, e era um segundo lugar para trocar de squad. O
                  squad se abre pelo card ou pela coluna da aba Squads, e a volta à
                  lista é o primeiro passo da trilha. */}
            </>
          }
          center={
            <>
              {/* Com largura, as abas; sem, um menu com a aba aberta no rótulo (como no
                  PC, 21/10). A aba do cliente abre a barra, separada das cinco
                  bibliotecas; o Workflows saiu do header: o squad se edita pelo
                  "Editar Workflow" da ficha, e a rota segue (`studioPath(slug, "workflows")`). */}
              <Tabs
                value={tab}
                onValueChange={(v) => trocarDeAba(v as StudioTab)}
                className="hidden @4xl/header:block"
              >
                <TabsList variant="reveal" size="xs">
                  {abasVisiveis.map((a, i) => (
                    <Fragment key={a.value}>
                      {i > 0 && a.value === "squads" && (
                        <span aria-hidden className="mx-1 h-4 w-px self-center bg-border" />
                      )}
                      <TabsTrigger value={a.value}>
                        <a.Icone className="size-3.5" />
                        {a.rotulo}
                      </TabsTrigger>
                    </Fragment>
                  ))}
                </TabsList>
              </Tabs>
              <Switcher>
                <SwitcherTrigger
                  aria-label="Aba aberta"
                  icon={<Menu />}
                  label={abaAberta.rotulo}
                  hideChevron
                  className="@4xl/header:hidden"
                />
                <SwitcherContent align="center" aria-label="Abas">
                  {abasVisiveis.map((a, i) => (
                    <Fragment key={a.value}>
                      {i > 0 && a.value === "squads" && <SwitcherSeparator />}
                      <SwitcherItem
                        icon={<a.Icone />}
                        onSelect={() => trocarDeAba(a.value)}
                        aria-current={a.value === tab ? "page" : undefined}
                        className={a.value === tab ? "font-medium text-accent-foreground" : undefined}
                      >
                        {a.rotulo}
                      </SwitcherItem>
                    </Fragment>
                  ))}
                </SwitcherContent>
              </Switcher>
            </>
          }
          right={
            /* As ações são do SQUAD: sem um aberto, a direita fica vazia. O
               `div` fica mesmo assim, para o centro continuar no meio da
               barra (o frame divide a sobra entre os dois lados). */
            <div className="flex shrink-0 items-center gap-2">
              {/* O squad que se edita, ao lado do que o grava (21/10): sem a
                  aba Workflows, nada no header dizia qual estava aberto. É o nome do
                  rascunho, então acompanha o campo do bloco 1 a cada tecla. */}
              {squad && tab === "workflows" && (
                <span className="max-w-60 truncate text-small font-medium @max-4xl/header:hidden">
                  {(draft.squad ?? squad).name.trim() || "Squad sem nome"}
                </span>
              )}
              {/* O gravar só existe onde se edita o squad, o plano (21/10): nas
                  bibliotecas ele ficava solto ao lado dos Salvar de cada editor. Quem usa o
                  squad também não fica aqui (26/10): os clientes moram na coluna da ficha. */}
              {squad && tab === "workflows" && (
                <AcaoDoSquad
                  pendencias={bloqueado ? pendencias : 0}
                  publicado={publicado}
                  sujo={draft.dirty}
                  gravando={gravando}
                  onSalvarSquad={() => void salvarSquad()}
                  onSalvarRascunho={() => void salvarRascunho()}
                  onVerPendencias={() => setValidationOpen(true)}
                />
              )}
            </div>
          }
        />
      }
    >
      {/* Bloco, e não flex: as abas abaixo já trazem a própria linha
          `flex h-full`, e transformar isto em item de flex colapsaria a coluna
          da direita da aba Agentes. */}
      <div className="relative h-full min-h-0">
      {/* A aba Agentes troca os DOIS lados pela estrutura da seção Agentes da
          biblioteca (`/canvas/library/agents`): o `AgentsExplorer` traz a própria
          lateral de 260px — a mesma medida do `CanvasTreePane` — e a ficha do
          agente à direita. Por isso ele entra NO LUGAR desta linha, e não dentro
          dela: a raiz do explorer já é o `flex h-full min-h-0` que o canvas
          espera, e aninhá-lo colapsaria a coluna da direita. */}
      {tab === "client" ? (
        /* Sem cliente no seletor a aba não existe: volta à lista. */
        clienteDoSeletor ? (
          <ClientTabView
            tenantId={clienteDoSeletor}
            squadSlug={squad?.slug ?? null}
            gestosDoSquad={gestosDoSquad}
            podeCriarSquad={podeCriarSquad}
          />
        ) : (
          <Navigate to={studioPath(slug ?? null)} replace />
        )
      ) : tab === "agents" ? (
        /* Cabeçalho de seção + explorer, na mesma pilha que a biblioteca monta:
           o título na largura da árvore, os controles na coluna do conteúdo. Ele
           não existia aqui, e a falta cobrava caro — sem a barra de tipos, a aba
           ficava presa em Experts e stakeholder/persona eram inalcançáveis sem
           sair da rota de edição (2026-09-05). */
        <div className="flex h-full min-h-0 flex-col">
          <AgentsExplorer
            /* O cabeçalho entra DENTRO do explorer (2026-09-08), na coluna do
               conteúdo: a navegação, à esquerda, tem altura total e passa por
               fora dele. Sem título — "Agentes" já está aceso na aba do header,
               e repetir logo abaixo dizia a mesma coisa duas vezes. A busca é a
               lupa na ponta direita da linha das abas. */
            header={
              <LibrarySectionHeader
                search={{
                  label: "Buscar agente",
                  placeholder: "Buscar por nome ou papel",
                  value: agentQuery,
                  onChange: setAgentQuery,
                }}
                /* O mesmo botão do header da biblioteca, com o substantivo
                   da variante; na aba de personas não há o que criar aqui
                   (as personas vêm de /personas). */
                actions={
                  <>
                    {voltarAoWorkflow}
                    {agentKindToCreate(agentTab) && (
                      <Button variant="ghost" size="xs" onClick={criarAgente}>
                        <Plus />
                        {agentTab === "agent-stakeholder" ? "Criar stakeholder" : "Criar agente"}
                      </Button>
                    )}
                  </>
                }
              >
                <AgentKindTabs
                  value={agentTab}
                  onChange={trocarAbaDeAgentes}
                  /* Arquivados por último, e só para quem autora (15/10). */
                  comArquivados={podeCriarSquad}
                />
              </LibrarySectionHeader>
            }
            experts={agentesDaAba}
            selection={agenteAberto}
            onSelect={setAgenteAberto}
            onResetSelection={() => setAgenteAberto(null)}
            /* O mesmo gesto do botão acima, como card fantasma no começo da
               galeria (11/09), o par do "+ Criar squad" da prateleira. */
            onCreateExpert={agentKindToCreate(agentTab) ? criarAgente : undefined}
            /* O agente em branco fica no topo da galeria e da lista, fora da ordem
               alfabética: "Novo agente" ainda não é nome, e ordenado ele sumiria no "N". */
            rascunhoId={agenteEmBranco?.slug}
            orquestrador={orquestradorNaAba}
            /* A barra de tipos de agente vive no cabeçalho acima, como
               no LibraryView — e por isso `agentTab` deixou de ser fixo. As
               personas vêm da lista de participantes, junto com os agentes. */
            agentTab={agentTab}
            onAgentTabChange={trocarAbaDeAgentes}
            personas={personasDaAba}
            /* Os grupos do ESCOPO, não das pessoas carregadas: a lista é paginada. A escolha
               volta por `onPersonaGroupChange` e vira o `group_id` da lista. */
            personaGroups={gruposDePersona.grupos}
            onPersonaGroupChange={setGrupoDePersona}
            /* A rolagem infinita: ao chegar ao fim da grade, a página seguinte. A aba
               Arquivados não pagina: o arquivo vem inteiro. */
            rodapeDaGaleria={
              naAbaDeAgentesArquivados ? undefined : <CarregarMaisAoRolar
                hasMore={participantes.hasMore}
                loading={participantes.loading}
                loadingMore={participantes.loadingMore}
                error={participantes.loadMoreError}
                onLoadMore={participantes.loadMore}
              />
            }
            personasVazio={vazioDePersonas}
            /* AQUI se autora (2026-09-08). A ficha do agente é editável NO
               LUGAR, sem modal; a biblioteca abre a mesma ficha sem esta prop e
               por isso só lê. Grava no `agent/update` da loja, que é o mesmo
               caminho do form antigo — o que muda é o gesto.

               O rascunho chega INTEIRO, no "Salvar" (2026-09-09): antes cada
               campo gravava sozinho, no blur, e um nome trocado no meio de uma
               descrição pela metade já era um `agent/update`. Com um commit por
               ficha, "Cancelar" existe de verdade.

               Só agente do CORPUS: o expert da vitrine não tem `slug` na loja e
               um update dele não teria onde pousar. */
            /**
             * AQUI se grava, e agora se grava NO BANCO.
             *
             * Dois caminhos, um gesto. Criar (`POST`) quando a ficha aberta é o agente em
             * branco que ainda não existe; salvar (`PUT`) no resto. Os dois esperam a
             * rota: devolver `true` antes da resposta fecharia a ficha e perderia o
             * rascunho numa recusa.
             *
             * ⚠ O corpo do `PUT` sai do `_cru` (F-2). O `PUT` da v3 é substituição TOTAL:
             * montá-lo com o que a ficha conhece zeraria `uses_methods`, `uses_dossiers`,
             * `uses_datasets` e `default_knowledge` em silêncio, sem erro nenhum. Por isso
             * a ficha precisa ter sido carregada antes — é o que o efeito acima garante.
             */
            onSaveAgent={async (expert, rascunho) => {
              const criando = criacaoPendente === expert.id;
              const cru = criando ? null : acervoDeAgentes.fichaDe(expert.id)?._cru;
              /* RECUSA em vez de sumir com a edição (21/09): sem o cru não há como montar
                 um corpo que preserve o que a tela não modela, e gravar assim mesmo seria
                 exatamente o apagão silencioso da F-2. A ficha fica aberta com o
                 rascunho. */
              if (!criando && !cru) {
                toast.error("A ficha deste agente não carregou. Recarregue e tente de novo.");
                return false;
              }
              /* A CLASSE volta pela ficha (16/09), e o acervo a guarda no arquétipo, de
                 onde o `kind` sai. Stakeholder grava `stakeholder`; especialista mantém o
                 arquétipo que já tinha (Pensador, Avaliador e Sintetizador seguem no
                 acervo, fora da tela) e só vira `expert` quando deixa de ser
                 stakeholder. */
              const anterior = cru?.archetype ?? (criando ? "expert" : "expert");
              const archetype =
                rascunho.kind === "stakeholder"
                  ? "stakeholder"
                  : anterior === "stakeholder"
                    ? "expert"
                    : anterior;
              /* O vínculo que já existia é PRESERVADO: `purpose` diz por que aquele agente
                 usa aquele método, e nada disso passa pela ficha. Reconstruí-lo do zero
                 apagaria texto autorado à mão por causa de uma reordenação.

                 ⚠ O método NOVO entra com `modes: []`, e não com os modos do card: o
                 catálogo do seletor (`AgentMethodOption`) não traz `modes`. Antes eles vinham da
                 fixture, que era o que havia. */
              const vinculoPorSlug = new Map(
                (cru?.methods ?? []).map((m) => [m.method_slug, m]),
              );
              const methodBindings = rascunho.methodSlugs.map((slug, i) => {
                const antigo = vinculoPorSlug.get(slug);
                return {
                  methodSlug: slug,
                  purpose: antigo?.purpose ?? "",
                  modes: antigo?.modes ?? [],
                  ordinal: i,
                };
              });
              const persona = rascunho.perspective
                ? comPerspectiva(cru?.persona ?? "", rascunho.perspective)
                : (cru?.persona ?? "");

              const resposta = criando
                ? await acervoDeAgentes.criarAgente({
                    slug: expert.id,
                    name: rascunho.name,
                    archetype,
                    description: rascunho.description,
                    persona,
                    methods: methodBindings.map((b) => ({
                      method_slug: b.methodSlug,
                      purpose: b.purpose,
                      modes: b.modes,
                      ordinal: b.ordinal,
                    })),
                    ...(rascunho.avatarUrl ? { avatar_url: rascunho.avatarUrl } : {}),
                  })
                : await acervoDeAgentes.salvarAgente(
                    expert.id,
                    corpoDoAgente(cru!, {
                      name: rascunho.name,
                      description: rascunho.description,
                      archetype,
                      persona,
                      methodBindings,
                      ...(rascunho.avatarUrl ? { avatarUrl: rascunho.avatarUrl } : {}),
                    }),
                  );
              /* `useMutation` devolve `undefined` quando recusou — e já mostrou o toast.
                 A ficha fica aberta com o rascunho, que é o ponto. */
              if (!resposta) return false;

              if (criando) {
                setCriacaoPendente(null);
                setAgenteEmBranco(null);
              }
              /* Mudou de classe numa aba recortada (Especialistas ou Stakeholders): a tela
                 vai junto para a aba nova, com a ficha ainda aberta. Sem isso a ficha
                 ficaria numa aba que não lista mais o agente. É o `setAgentTab` cru de
                 propósito: o `trocarAbaDeAgentes` fecha o item, e aqui o item é o que se
                 acabou de salvar. Em "Todos" nada muda. */
              const abaDaClasse: AgentsTab =
                rascunho.kind === "stakeholder" ? "agent-stakeholder" : "agent-expert";
              if (agentTab !== "agent-all" && agentTab !== abaDaClasse) setAgentTab(abaDaClasse);
              return true;
            }}
            /* Sem recorte: a lista inteira vem do acervo, e tudo que está nela tem onde
               a escrita pousar. O `podeAutorarAgente` existia porque a lista misturava a
               vitrine (sem card, sem onde gravar) com a loja; ela não mistura mais.

               O gate de PAPEL não está aqui e não precisa estar: o estúdio inteiro é
               `mjv-admin` desde 23/09/2026 (ver `useCanCreateSquad` acima), e a rota da
               v3 exige o mesmo papel em `x-app-roles`. Repetir a regra numa terceira
               camada daria três lugares para ela divergir. */
            onEditarMetodo={(slug) => {
              setMetodoPedido(slug);
              irParaAba("methods");
            }}
            onEditarDossie={(docId) => {
              setDossiePedido(docId);
              irParaAba("dossiers");
            }}
            /* O arquivo de agentes (porte do `a65fdb4`): a ficha leva Arquivar e Excluir
               (ícones), a grade leva checkboxes, e as ações dos marcados moram na linha
               da trilha. Na aba Arquivados a ficha só lê e leva Restaurar e Excluir. */
            onArchiveAgent={(expert) => void arquivarAgentes([expert])}
            onDeleteAgent={(expert) => void excluirAgentes([expert])}
            /* A lente em prosa e as tensões só se editam no editor completo, que até 23/10
               não tinha porta: a rota existia e nenhuma tela levava a ela. */
            onOpenAgentEditor={(expert) =>
              navigate(`/canvas/library/agents/${encodeURIComponent(expert.id)}/edit`)
            }
            acoesDoArquivado={
              naAbaDeAgentesArquivados && podeCriarSquad
                ? (e) => (
                    <AcoesDoArquivado
                      substantivo="agente"
                      ocupado={arquivoDeAgentes.ocupado}
                      onRestaurar={() =>
                        void arquivoDeAgentes.restaurar(e.id).then((ok) => {
                          if (ok) fecharSeSaiu([e.id]);
                        })
                      }
                      onExcluir={() => void excluirAgentesArquivados([e.id])}
                    />
                  )
                : undefined
            }
            totalDeAgentes={naAbaDeAgentesArquivados ? agentesAtivos.length : undefined}
            selecao={
              podeCriarSquad ? { marcados: agentesMarcados, onToggle: alternarAgente } : undefined
            }
            acoesDaTrilha={
              !podeCriarSquad || agenteAberto || agentesMarcadosNaLista.length === 0 ? undefined : naAbaDeAgentesArquivados ? (
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={arquivoDeAgentes.ocupado}
                  onClick={() =>
                    void excluirAgentesArquivados(agentesMarcadosNaLista.map((a) => a.id))
                  }
                >
                  <Trash2 />
                  Excluir
                </Button>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={arquivoDeAgentes.ocupado}
                    onClick={() => void arquivarAgentes(agentesMarcadosNaLista)}
                  >
                    <Archive />
                    Arquivar
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={arquivoDeAgentes.ocupado}
                    onClick={() => void excluirAgentes(agentesMarcadosNaLista)}
                  >
                    <Trash2 />
                    Excluir
                  </Button>
                </>
              )
            }
            confirmarDescarte={() =>
              confirm({
                title: "Descartar as alterações?",
                description: "As alterações neste agente serão perdidas.",
                confirmLabel: "Descartar",
                tone: "destructive",
              })
            }
            methodCatalog={catalogoDeMetodos.methods}
            methodCatalogStatus={catalogoDeMetodos}
            editarAoAbrir={
              agenteAberto?.kind === "expert" &&
              (agenteAberto.expertId === edicaoPedida ||
                agenteAberto.expertId === criacaoPendente)
            }
            onEditingEnd={(expert, salvou) => terminouEdicao(expert.id, salvou)}
            /* SEM `squadsUsing` (T18). O "Squads que usam este agente" saía de
               `squadsUsingAgent(state, …)`, e `state.squads` é a FIXTURE: nada despacha
               uma lista de squads do banco para a loja, e o `GET /squad/v1/squads`
               devolve `members_count`, não o elenco (`SquadResumo`, `schemas.py:318`).
               O vínculo reverso só existe no banco — a v3 o prova no 409 de arquivar,
               que nomeia os squads —, mas não há rota que o LEIA.

               Ausente, a ficha não diz nada, que é o degradê que a prop já previa. Dizer
               uma lista de squads do repositório seria pior: a pessoa iria procurar no
               painel um squad que o painel não tem. Volta em uma linha quando existir
               `GET /squad/v1/agents/{slug}/usos`. */
            /* Ponto de vista e raciocínio: as seções da prosa do card, que só
               a loja tem. Expert só da vitrine não tem card, e a ficha dele
               não mostra as seções. */
            perspectiveOf={(id) => {
              const doCorpus = state.agents.find((a) => a.slug === id);
              return doCorpus ? perspectivaDoAgente(doCorpus.persona) : undefined;
            }}
            /* SEM `onCreateMethod` (T18, D-3 / ASM-14). O gesto de cadastrar método pela
               ficha saiu: ele gravava por `method/create`, que é sessão de navegador — o
               método aparecia no repertório, sumia no F5, e o card prometido em
               `library/methods` nunca existia. Cadastrar é gesto da aba Métodos, e ela
               ganha rota na spec `studio-metodos-crud`. */
            /* Carregando, a galeria diria "Nenhum perfil nesta categoria ainda." —
               a lista vazia do fetch é indistinguível da categoria vazia.

               O estado é o da LISTA (participantes), que é o que a galeria desenha. Fora
               da sub-aba Personas: lá quem fala é o `personasVazio`, com a frase dela. */
            emptyState={
              agentTab === "agent-persona" || naAbaDeAgentesArquivados ? undefined : participantes.loading ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Carregando agentes…
                </p>
              ) : participantes.error ? (
                /* Sem cair em outra fonte (AV3-05). */
                <p role="alert" className="py-8 text-center text-sm text-destructive">
                  Não foi possível carregar os agentes · {participantes.error}
                </p>
              ) : undefined
            }
          />
        </div>
      ) : tab === "dossiers" ? (
        /* A seção Dossiês da biblioteca (`/canvas/library/dossiers`), inteira:
           a árvore de pastas à esquerda e o documento à direita, com o mesmo
           cabeçalho — título e busca. */
        <KnowledgeExplorer
          acervo={acervoDeDossies}
          query={knowledgeQuery}
          docPedido={dossiePedido}
          onDocPedidoConsumido={() => setDossiePedido(null)}
          /* O gate das SETE escritas do acervo, do mesmo conjunto que o servidor
             exige (`require_mjv_admin`). Era a constante `true` com um comentário
             dizendo que bastava autorar — e isso era falso desde que as rotas
             nasceram: o mjv-member via os botões todos e levava 403 em cada clique.
             O acervo é da PLATAFORMA, não do cliente, e quem o cura é o mjv-admin. */
          canUpload={podeCurarOAcervo}
          /* Como Agentes e Métodos (2026-09-09): o cabeçalho entra DENTRO do
             explorer, sobre a coluna do conteúdo, e a busca é a lupa na ponta
             direita da linha. Sem título — a aba acesa no header já diz onde se
             está. */
          header={
            <LibrarySectionHeader
              actions={voltarAoWorkflow}
              search={{
                label: "Buscar na biblioteca",
                placeholder: "Buscar por nome, descrição ou tag",
                value: knowledgeQuery,
                onChange: setKnowledgeQuery,
              }}
            />
          }
          /* "Agentes que usam este dossiê" — a mesma contagem por AGENTE da
             biblioteca (KNOWLEDGE de 03/09), resolvida contra o corpus. */
          agentsUsing={(docId) => agentsUsingDossier(docId, agentesDaAba)}
        />
      ) : tab === "deliverable" ? (
        /* O entregável inteiro, como a sala o desenha, com a barra da
           estrutura à direita (`studio/deliverable/DeliverableView`). Lê e
           escreve o MESMO rascunho das outras abas. Sem squad é a biblioteca
           de templates e componentes, só leitura. */
        <DeliverableView
          /* Trocar de squad pelo seletor da Estrutura remonta a vista, que abre
             na estrutura do squad novo. */
          key={squad?.slug ?? "sem-squad"}
          squad={squad}
          recipe={recipe}
          agents={state.agents}
          corpus={loadModulosCorpus()}
          onChangeSquad={draft.setSquad}
          onSalvar={salvarEstrutura}
          componentesDoBanco={componentesDoBanco}
          gera={geraDosMetodos}
          squads={squadsOrdenados}
          recipes={state.recipes}
          onTrocarDeSquad={(destino) => void trocarDeSquad(destino)}
        />
      ) : tab === "methods" ? (
        /* Idem para `/canvas/library/methods`: modo → métodos daquele modo na
           lateral, card à direita. As ações de escrita continuam recusando com
           o motivo, como recusam na biblioteca — o repertório vem do
           repositório do motor.

           Desde 2026-09-09 Métodos segue a forma de AGENTES, não a de Dossiês:
           o cabeçalho entra DENTRO da estante, sobre a coluna do conteúdo, e a
           árvore de modos passa a começar abaixo dele. A busca é a lupa na
           ponta direita da linha; onde Agentes tem a barra de tipos, aqui não
           há nada ainda, e é essa zona que recebe as abas quando houver. */
        <MethodShelf
          acervo={estanteDeMetodos}
          canCreate={podeCurarOAcervo}
          createTriggerRef={metodoCreateRef}
          query={methodQuery}
          metodoPedido={metodoPedido}
          onMetodoPedidoConsumido={() => setMetodoPedido(null)}
          header={
            <LibrarySectionHeader
              actions={
                <>
                  {voltarAoWorkflow}
                  {/* O mesmo botão do "Criar agente" e do "Criar squad": aparece
                      com a estante em qualquer estado (vazia, carregando, com
                      erro), e some para quem não cura — a rota recusaria. */}
                  {podeCurarOAcervo && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => metodoCreateRef.current?.()}
                    >
                      <Plus />
                      Criar método
                    </Button>
                  )}
                </>
              }
              search={{
                label: "Buscar método",
                placeholder: "Buscar por nome ou descrição",
                value: methodQuery,
                onChange: setMethodQuery,
              }}
            />
          }
        />
      ) : tab === "squads" ? (
        /* A aba Squads (11/09): a lista dos squads autorados, a mesma
           prateleira da biblioteca, na MESMA moldura de Agentes, Dossiês e
           Entregável: coluna da esquerda de 260px com a lista por nome (o
           squad aberto aceso), cabeçalho com situação, busca e "Criar squad",
           e a grade de cards. Clicar num card ou num nome abre o squad no
           Workflows; o card fantasma cria um.

           `key` própria nas duas molduras deste ternário (14/09): na mesma
           posição da árvore o React reaproveitava a instância, e a coluna
           recolhida aqui chegava recolhida no Workflows. */
        <Moldura
          key="squads"
          arvoreLabel="Lista de squads"
          /* Com um squad aberto o cabeçalho sai (usuário, 26/09): abas,
             busca e "Criar squad" falam da grade, que a ficha substituiu.
             Soltar o squad pela trilha devolve os dois. */
          header={
            squad ? null : (
              <LibrarySectionHeader
                search={{
                  label: "Buscar squad",
                  placeholder: "Buscar por nome ou descrição",
                  value: squadQuery,
                  onChange: setSquadQuery,
                }}
                actions={
                  podeCriarSquad && !naAbaDeArquivados ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      /* O diálogo é da prateleira, montada nas mesmas condições
                         deste cabeçalho: sem squad selecionado. */
                      onClick={() => squadCreateRef.current?.()}
                    >
                      <Plus />
                      Criar squad
                    </Button>
                  ) : undefined
                }
              >
                <SectionTabs<SquadsTab>
                  tabs={abasDeSquads}
                  value={squadTab}
                  onChange={trocarAbaDeSquads}
                  ariaLabel="Situação do squad"
                />
              </LibrarySectionHeader>
            )
          }
          trilha={<Trilha passos={trilhaDeSquads} />}
          /* As ações dos marcados, na linha da trilha: agem sobre a seleção da grade e
             somem com a ficha aberta, que tem as suas. Nos Arquivados, Excluir; nas
             outras abas, Arquivar e Excluir. */
          acoesDaTrilha={
            !podeCriarSquad || squad || arquivadoNaTela || marcadosDoAcervo.length === 0 ? undefined : naAbaDeArquivados ? (
              <Button
                variant="ghost"
                size="xs"
                disabled={arquivo.ocupado}
                onClick={() => void excluirArquivados(Object.keys(marcados))}
              >
                <Trash2 />
                Excluir
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={arquivo.ocupado}
                  onClick={() => void arquivarMarcados()}
                >
                  <Archive />
                  Arquivar
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={arquivo.ocupado}
                  onClick={() => void excluirDoAcervo(marcadosDoAcervo)}
                >
                  <Trash2 />
                  Excluir
                </Button>
              </>
            )
          }
          arvore={
            naAbaDeArquivados ? (
              /* Os arquivados, pelo nome: clicar abre a ficha deles à direita. */
              <ArtifactTree
                mode="navigate"
                size="xs"
                selectedId={arquivadoAberto ? `squad:${arquivadoAberto}` : undefined}
                nodes={squadsArquivados.map((s) => ({
                  id: `squad:${s.slug}`,
                  name: nomeDoSquad(s),
                  kind: "squad" as const,
                  source: s.slug,
                }))}
                onActivate={(node) => setArquivadoAberto(node.source as string)}
              />
            ) : (
            /* Clicar num nome SELECIONA o squad (a ficha aparece à direita);
               abrir no Workflows é o botão "Editar Workflow" da ficha. O ⋮ de cada
               linha arquiva e exclui, para quem cria squad. */
            <ArvoreDeSquads
              squads={squadsDaColuna}
              selecionado={slug}
              onAbrir={(s) => void trocarDeSquad(s.slug)}
              acoes={gestosDoSquad && ((s) => acoesDoSquad(s, gestosDoSquad))}
            />
            )
          }
          aberto={
            !naAbaDeArquivados && squad && fichaDoSquad ? (
              <ColunaDoSquad
                squad={squad}
                clientes={clientesDoSquad}
                vista={vistaDoSquad}
                onVista={setVistaDoSquad}
              />
            ) : undefined
          }
        >
          {naAbaDeArquivados && arquivadoNaTela ? (
            /* A MESMA ficha das outras abas, com as ações do arquivo no lugar das de
               autoria. O arquivado que só o banco conhece mostra nome e descrição. */
            <div className="flex min-h-0 flex-1">
              <SquadExplorerBody
                squad={studioSquadToExpertSquad(
                  arquivadoNaTela,
                  state.recipes.find((r) => r.slug === arquivadoNaTela.recipeSlug) ?? null,
                )}
                experts={expertsDaLoja}
                somenteResumo
                actions={
                  <AcoesDoArquivado
                    substantivo="squad"
                    ocupado={arquivo.ocupado}
                    onRestaurar={() =>
                      void arquivo.restaurar(arquivadoNaTela.slug).then((ok) => {
                        if (ok) setArquivadoAberto(null);
                      })
                    }
                    onExcluir={() => void excluirArquivados([arquivadoNaTela.slug])}
                  />
                }
              />
            </div>
          ) : naAbaDeArquivados ? (
            <AuthoredSquadShelf
              canCreate={false}
              tab={squadTab}
              query={squadQuery}
              arquivados
              selecao={{
                marcados: slugsMarcados,
                onToggle: (alvo, marcado) => alternarSquad(doSquad(alvo), marcado),
              }}
              onOpen={(s) => setArquivadoAberto(s.slug)}
            />
          ) : squad && fichaDoSquad ? (
            /* A área da direita é a ficha do squad selecionado: o corpo do
               diálogo da biblioteca, sem o diálogo. Duplicar e "Abrir no
               Workflows" no rodapé; sem "Fechar", porque a trilha da coluna e
               o seletor do header já soltam o squad. */
            <div className="flex min-h-0 flex-1">
              <SquadExplorerBody
                squad={fichaDoSquad}
                experts={expertsDaLoja}
                onDuplicate={podeCriarSquad ? () => duplicar(squad) : undefined}
                onArchive={podeCriarSquad ? () => void arquivarSquad(squad) : undefined}
                onDelete={podeCriarSquad ? () => void excluirAberto(squad) : undefined}
                audience={
                  squad.audience ??
                  audienceForDisplay(engineSlugOfSquad(fichaDoSquad), audienceOf)
                }
                /* Só o squad do corpus edita a audiência pelo `PUT`; a cópia em
                   rascunho tem a dela na loja. */
                audienceSlug={squad.audience ? undefined : squad.slug}
                /* A ficha edita os DADOS (nome e descrição) e o Workflows o
                   processo: as duas portas que o comentário de 11/09 nomeia.
                   `save` com o squad explícito porque a edição vive num buffer
                   da ficha, e o `squad` do rascunho ainda não a viu. */
                onSaveContent={
                  podeCriarSquad
                    ? ({ name, description }) => {
                        draft.save({ ...squad, name, description });
                        /* Vai ao banco também (22/10): até aqui só a loja mudava, e o F5
                           voltava o nome antigo. O squad só desta aba grava no primeiro
                           Continuar, com o nome novo. */
                        if (!doBanco) return;
                        void salvarSquadDaTelaV3(
                          squad.slug,
                          { name: name.trim() || squad.name, description: description.trim() || null },
                          accessToken,
                        ).then((r) => {
                          if ("mensagem" in r) toast.error("Nome e descrição não salvos", { description: r.mensagem });
                        });
                      }
                    : undefined
                }
                onOpenInStudio={() => navigate(studioPath(squad.slug, "workflows"))}
                openInStudioLabel="Editar Workflow"
                /* Só o resumo: a coluna da Moldura já é a navegação desta aba. */
                somenteResumo
                /* O card do template abre o bloco 4 do Workflows num diálogo. */
                entregavelDesenhado={entregavelDesenhado}
                /* Processos e Entregável trocam o resumo sob a linha do nome; a
                   grade é a do acervo, e o clique na célula leva ao Workflows,
                   onde o processo se edita. */
                corpo={
                  vistaDoSquad === "processos" ? (
                    <ProcessosDoSquad
                      squad={squad}
                      ficha={fichaDoSquad}
                      recipe={recipe}
                      agentes={state.agents}
                      onEditar={() => navigate(studioPath(squad.slug, "workflows"))}
                      gestoDoClique={GESTO_DO_WORKFLOWS}
                    />
                  ) : vistaDoSquad === "entregavel" ? (
                    <EntregavelNaPagina squad={fichaDoSquad} entregavelDesenhado={entregavelDesenhado} />
                  ) : undefined
                }
              />
            </div>
          ) : (
            <AuthoredSquadShelf
              createTriggerRef={squadCreateRef}
              canCreate={podeCriarSquad}
              tab={squadTab}
              query={squadQuery}
              /* A lista do Studio é o acervo do banco (`/squad/v1/squads`, 25/09);
                 a biblioteca segue na loja. */
              fonte="v3"
              cliente={naAbaDeArquivados ? null : pastaDoCliente}
              /* Marcar é autoria: só quem cria arquiva e exclui. */
              selecao={
                podeCriarSquad
                  ? {
                      marcados: slugsMarcados,
                      onToggle: (alvo, marcado) => alternarSquad(doSquad(alvo), marcado),
                    }
                  : undefined
              }
              /* O clique no card escolhe o squad e abre a ficha à direita; o
                 Workflows é o rodapé dela. A faixa de hover `Editar dados ·
                 Editar workflow` (11/09) saiu em 22/09 (usuário). */
              onOpen={(s) => void trocarDeSquad(s.slug)}
            />
          )}
        </Moldura>
      ) : !squad || !recipe ? null : (
        /* O Workflows do squad: as duas vistas do mesmo rascunho, na MESMA
           moldura das bibliotecas (2026-09-14). A coluna de 260px leva as
           abas `Plano · Code` no topo e o sumário embaixo, e recolhe num rail
           como as outras.

           Entre 09/09 e 14/09 barra e sumário flutuavam sobre a vista, para
           não cobrar largura da leitura. O usuário pediu a coluna de volta: o
           recolher é quem devolve a largura a quem quiser.

           A coluna ENTRA aberta sempre (usuário, 14/09): a `key` própria faz
           o Workflows montar uma moldura nova, sem herdar o recolher da aba
           Squads. */
        <Moldura
          key="workflows"
          abertaAoEntrar
          header={null}
          topo={
            <div className={NA_LINHA_DO_LOGO}>
              <WorkflowBand view={vista} onViewChange={setVista} />
            </div>
          }
          arvoreLabel="Sumário do workflow"
          arvore={
            /* O MESMO sumário nas duas vistas, com dois destinos: no
               plano desliza até o slide do bloco; no Code acende as
               linhas do YAML daquele bloco (`campoDoBloco`), e o item
               aceso é o bloco da seleção, não o scrollspy. */
            <div className={NA_LINHA_DO_LOGO}>
            <PlanOutline
              active={vista === "code" ? blocoDoCampo(selection).bloco : planoAberto}
              estados={planBlockStates(squad, recipe)}
              fases={fasesDoPlano}
              /* No plano a fase só fica acesa enquanto o Processo é o
                 bloco à vista: deslizar para outro slide apaga o galho
                 sem esquecer a escolha, que volta ao voltar.

                 `faseAbertaDoPlano` é a MESMA conta da fila do bloco 3
                 (2026-09-10): sem ela o galho ficava apagado na entrada,
                 quando ninguém escolheu nada e a fila já mostra a
                 primeira, e ficava preso a um id morto depois de apagar
                 a fase aberta. */
              faseAtiva={
                vista === "code"
                  ? blocoDoCampo(selection).fase
                  : planoAberto === "processo"
                    ? faseAbertaDoPlano(fasesDoPlano, faseAberta)
                    : null
              }
              onSelect={
                vista === "code"
                  ? (id) => setSelection(campoDoBloco(id))
                  : irParaBlocoDoPlano
              }
              onSelectFase={
                vista === "code"
                  ? (phaseId) => setSelection(`phase:${phaseId}`)
                  : irParaFaseDoPlano
              }
            />
            </div>
          }
        >
          {/* A situação do squad no canto do conteúdo (24/09): ela descreve o
              que se edita aqui, e o header fica só com o nome e a ação. Absoluta, para não
              empurrar o plano nem o Code. */}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <Badge
            variant={publicado ? "success" : "warning"}
            size="2xs"
            className="absolute right-4 top-3 z-10"
          >
            {publicado ? "Ativa" : "Rascunho"}
          </Badge>
          {vista === "code" ? (
            /* O Code rola na vertical, e por isso tem ScrollArea. Linha de
               YAML dobrada em 80 colunas não cabe na medida de um
               formulário — o código ganha mais largura. */
            <ScrollArea className="min-h-0 flex-1">
              <div className="w-full max-w-6xl p-6">
                <CodeView
                  files={arquivos}
                  selection={selection}
                  onApply={(id, texto) =>
                    aplicarArquivo(id, texto, {
                      squad,
                      recipe,
                      setSquad: draft.setSquad,
                      setRecipe: draft.setRecipe,
                    })
                  }
                />
              </div>
            </ScrollArea>
          ) : (
            /* O plano é a faixa de slides, que rola por conta própria e
               precisa da ALTURA da tela — dentro do viewport de um ScrollArea
               o `h-full` das colunas não tem de que herdar e a página colapsa
               na altura do conteúdo. Lê e escreve o MESMO rascunho das outras
               abas — por isso recebe `draft.setSquad`/`setRecipe`. Sem
               `onBack`: o header do compor já tem a volta. */
            <PlanContent
              squad={squad}
              recipe={recipe}
              savedAt={draft.savedAt}
              outrosNoProcesso={outrosNoProcesso}
              setSquad={draft.setSquad}
              setRecipe={draft.setRecipe}
              propostos={draft.propostos}
              proporRoteiro={proporRoteiro}
              ensaioDoRoteiro={ensaioDoRoteiro}
              /* O assento que o "Ir para o campo" apontou acende na mesa. */
              assentoDestacado={
                selection.startsWith("cast:") ? selection.slice("cast:".length) : undefined
              }
              aplicar={draft.set}
              opcoesDeProcesso={opcoesDeProcesso.filter((o) => o.slug !== recipe.slug)}
              onSwitchRecipe={draft.switchRecipe}
              onAddPhase={() => setAddPhaseOpen(true)}
              /* Quem pergunta é daqui: apagar uma fase pergunta o que
                 aponta para ela, e essa pergunta não pode existir em duas
                 versões. */
              onRemovePhase={(phaseId) => void removerFase(phaseId)}
              onOpenMethods={() => irParaAba("methods")}
              /* Quem desliza é a faixa de slides do plano, então é ela quem
                 diz em que bloco a leitura está; o `PlanOutline` da lateral
                 só acende. Passar o setter direto (referência estável)
                 mantém o efeito do scrollspy ligado a um listener só. */
              onActiveBlockChange={setPlanoAberto}
              /* A fila do bloco 3 e o galho do Processo na trilha são a
                 MESMA escolha (usuário, 10/09): quem guarda é esta tela,
                 as duas leem daqui e as duas escrevem aqui. Antes eram
                 dois estados, e clicar num deixava o outro para trás. */
              faseEscolhida={faseAberta}
              onEscolherFase={setFaseAberta}
              onEditAgent={editarAgentePelaMesa}
              onSalvarProcesso={salvarProcesso}
              onSalvarSobre={salvarSobre}
              onPersistirSquadNovo={persistirSquadNovo}
              onSalvarAgentes={salvarAgentes}
              onSalvarEntregavel={salvarEntregavel}
              componentesDoBanco={componentesDoBanco}
              gera={geraDosMetodos}
            />
          )}
          </div>
        </Moldura>
      )}

      </div>


      <ValidationDialog
        open={validationOpen}
        onOpenChange={setValidationOpen}
        resultado={draft.achados}
        dismissed={dismissed}
        onGoToField={irParaCampo}
        onDismiss={(achado) =>
          setDismissed((atual) => new Set([...atual, achado.fieldPath]))
        }
      />

      <Dialog open={addPhaseOpen} onOpenChange={setAddPhaseOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Adicionar fase</DialogTitle>
            <DialogDescription>
              A posição vem depois, reordenando. O nome entra no prompt de quem
              participa.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="nova-fase-nome">Nome</Label>
              <Input
                id="nova-fase-nome"
                value={novaFaseNome}
                placeholder="Ex.: Leitura regulatória"
                onChange={(e) => setNovaFaseNome(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAddPhaseOpen(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={!novaFaseNome.trim()}
              onClick={adicionarFase}
            >
              Adicionar fase
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* O 409 de uso: quem impede, NOMEADO. Um toast aqui diria "está em uso por 3" e
          deixaria a pessoa sem saber onde desfazer o vínculo. */}
      <Dialog open={bloqueio !== null} onOpenChange={(aberto) => !aberto && setBloqueio(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>&quot;{bloqueio?.o_que}&quot; está em uso</DialogTitle>
            <DialogDescription>
              Tire-o dos squads abaixo antes de apagar.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-1 text-sm">
            {(bloqueio?.quem ?? []).map((b) => (
              <li key={`${b.tipo}:${b.slug}`} className="text-foreground">
                {b.name}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button onClick={() => setBloqueio(null)}>Entendi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CanvasShell>
  );
}

/**
 * O gravar do squad, no header do plano (21/10). O rótulo diz o que o
 * clique faz com o pipeline: com campo obrigatório em branco é **Salvar rascunho**
 * (grava, e o squad fica em Rascunho), e o "Ver pendências" ao lado leva à revisão
 * com o "Ir para o campo"; rodável é **Salvar squad** (grava e põe no ar). Apaga
 * quando não há o que gravar: limpo e ativo, ou limpo e com pendência. O rascunho
 * limpo e rodável acende, porque salvar é publicá-lo. É o botão que diz se há
 * alteração por salvar: o header não tem outro aviso.
 */
function AcaoDoSquad({
  pendencias,
  publicado,
  sujo,
  gravando,
  onSalvarSquad,
  onSalvarRascunho,
  onVerPendencias,
}: {
  /** Os erros que impedem o pipeline de rodar; 0 = rodável. */
  pendencias: number;
  publicado: boolean;
  sujo: boolean;
  /** O banco ainda não respondeu ao último clique. */
  gravando: boolean;
  onSalvarSquad: () => void;
  onSalvarRascunho: () => void;
  onVerPendencias: () => void;
}) {
  const bloqueado = pendencias > 0;
  const apagado = gravando || (!sujo && (bloqueado || publicado));
  return (
    <div className="flex items-center gap-2">
      {bloqueado && (
        <Button variant="ghost" size="xs" onClick={onVerPendencias}>
          {pendencias === 1 ? "Ver 1 pendência" : `Ver ${pendencias} pendências`}
        </Button>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          {/* O `span` existe porque botão desabilitado não emite evento de
              ponteiro. `flex` no span: sem ele o wrapper herda line-height e
              fica meio pixel mais alto que o botão. */}
          <span className="flex" tabIndex={bloqueado ? 0 : -1}>
            <Button
              size="xs"
              onClick={bloqueado ? onSalvarRascunho : onSalvarSquad}
              disabled={apagado}
            >
              {gravando ? "Salvando…" : bloqueado ? "Salvar rascunho" : "Salvar squad"}
            </Button>
          </span>
        </TooltipTrigger>
        {bloqueado && (
          <TooltipContent side="bottom">
            {pendencias === 1
              ? "Falta 1 campo obrigatório para o squad rodar."
              : `Faltam ${pendencias} campos obrigatórios para o squad rodar.`}
          </TooltipContent>
        )}
      </Tooltip>
    </div>
  );
}

/** Restaurar e Excluir na ficha do item arquivado (squad ou agente). */
function AcoesDoArquivado({
  substantivo,
  ocupado,
  onRestaurar,
  onExcluir,
}: {
  substantivo: "squad" | "agente";
  ocupado: boolean;
  onRestaurar: () => void;
  onExcluir: () => void;
}) {
  return (
    <>
      <Button variant="ghost" size="sm" disabled={ocupado} onClick={onExcluir}>
        <Trash2 />
        Excluir {substantivo}
      </Button>
      <Button variant="secondary" size="sm" disabled={ocupado} onClick={onRestaurar}>
        <RotateCcw />
        Restaurar
      </Button>
    </>
  );
}
