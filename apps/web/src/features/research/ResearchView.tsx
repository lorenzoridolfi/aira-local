/**
 * ResearchView.tsx — Resultados da pesquisa (entrevista sintética).
 * Sidebar: Síntese button + lista de personas (accordion "Respostas").
 * Main: Síntese (blocos + perguntas) ou respostas da persona selecionada.
 */

import { useState, useMemo, useRef, useEffect, useCallback, type ReactNode } from "react";
import { useParams } from "react-router";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Skeleton } from "@aira/ui/components/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import { useEntrevistaResultados } from "./hooks/use-entrevista-resultados";
import { fetchEntrevista, hydrateReviewForResultados } from "./services/entrevistas-api";
import { useIsMobile } from "@aira/ui/components/use-mobile";
import { useSetTopbarActions } from "@/layouts/topbar-actions";

import { useAuth, useCanUseFeature } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import { useReview } from "@/providers/ReviewContext";
import type { EntrevistaResultado } from "@/features/users/types";
import { entrevistaPersonaToProfile } from "./lib/entrevista-persona";
import { ordenarRespostasPeloRoteiro } from "./lib/ordem-do-roteiro";
import type { PersonaProfile } from "@/features/users/types";
import {
  MOCK_RESULTADOS_MUNDO_LIVRE,
  MOCK_RESULTADOS_DONOS_VEICULOS_VIBRA,
  MOCK_RESULTADOS_MECANICOS_VIBRA,
  MOCK_USERS as INITIAL_USERS,
  MOCK_OUVINTES_BLOCKS,
  MOCK_PERSONA_GROUPS,
} from "@/mocks"; // @mock

/**
 * Mapa clusterId → resultado da entrevista. Ao abrir /research,
 * selecionamos a síntese correspondente ao grupo ativo em ReviewContext.
 */
const RESULTADOS_POR_CLUSTER: Record<string, EntrevistaResultado> = {
  "ouvintes-mundo-livre": MOCK_RESULTADOS_MUNDO_LIVRE,
  "donos-veiculos-vibra": MOCK_RESULTADOS_DONOS_VEICULOS_VIBRA,
  "mecanicos-vibra": MOCK_RESULTADOS_MECANICOS_VIBRA,
};
import { EditDataAlert } from "@/components/EditDataAlert";
import { GroupHeader } from "../review/components/GroupHeader";
import { GroupQuestionsModal } from "../users/components/GroupQuestionsModal";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { PageSidebarLayout } from "@/layouts/PageSidebarLayout";
import { MobileBlockSelector } from "./components/MobileBlockSelector";
import { MobilePersonaSelector } from "./components/MobilePersonaSelector";
import { ResearchDashboard } from "./components/ResearchDashboard";
import { SinteseBlocos } from "./components/SinteseBlocos";
import { SinteseGeralCard } from "./components/SinteseGeralCard";
import { blocoAnchorId } from "./components/bloco-anchor";
import { RespostasView } from "./components/RespostasView";
import { ResearchSidebar } from "./components/ResearchSidebar";
import { ResearchDownloadDropdown } from "./components/ResearchHeaderActions";
import type { AttributeChip } from "@/features/review/types";
import type { BlockId } from "./components/blocks/types";
import { BLOCK_IDS } from "./components/blocks/types";

/* ── Profile Modal (read-only, same layout as Users page) ── */

/* ── Helpers ────────────────────────────────────────────── */

/** Retorna true quando o resultado não contém dados prontos para exibir. */
export function isResultadoVazio(r: EntrevistaResultado): boolean {
  return (r.stats?.respostas ?? 0) === 0 || (r.personas?.length ?? 0) === 0;
}

// Movido para lib/ para o questionário (/quali/forms) reusar sem importar a view.
export { entrevistaPersonaToProfile };

/**
 * Lista de personas para a UI que precisa de pessoas reais (dashboard, sidebar de
 * respostas, RespostasView, export). Personas reais do resultado quando houver;
 * senão o fallback mock. Pura/exportada para teste — cobre o acesso direto por
 * URL/reload, onde `data` vem de `fetchedData` (GET /resultados), não do SSE.
 */
export function resolveResearchUsers(
  data: EntrevistaResultado | undefined,
  fallbackUsers: PersonaProfile[],
): PersonaProfile[] {
  if (data?.personas?.length) {
    return data.personas.map(entrevistaPersonaToProfile);
  }
  return fallbackUsers;
}

/**
 * Chips de atributos dos 3 blocos da aba "Dados da amostra". Prefere a `amostra`
 * real do resultado (`data`, que encadeia fetchedData); sem ela, cai no mock por
 * grupo ativo. Pura/exportada para teste.
 */
export function resolveAttributeChips(
  data: EntrevistaResultado | undefined,
  activeClusterId: string | undefined,
  mockGroups: ReadonlyArray<{ id: string; attributes?: AttributeChip[] }>,
): AttributeChip[] {
  if (data?.amostra?.attributes?.length) {
    return data.amostra.attributes;
  }
  if (!activeClusterId) return [];
  return mockGroups.find((g) => g.id === activeClusterId)?.attributes ?? [];
}

/**
 * Portões de carregamento/erro/vazio dos resultados reais. Só valem quando há
 * fetch em curso — ou seja, sem `entrevistaResultado` no contexto (SSE) e com
 * `entrevistaId`. Retorna `null` quando não há portão a exibir e o render
 * normal deve seguir.
 *
 * Função simples (não componente): o retorno é usado como early return de
 * ResearchView, então a árvore renderizada é exatamente a de antes — nenhum
 * nível novo de componente, nenhuma remontagem. Extraída para manter a
 * complexidade cognitiva de ResearchView sob o teto do Sonar (S3776); as
 * condições e a ordem delas são as originais.
 */
function renderResultadosGate({
  entrevistaId,
  entrevistaResultado,
  loading,
  error,
  fetchedData,
  onRetry,
}: {
  entrevistaId: string | undefined;
  entrevistaResultado: EntrevistaResultado | undefined;
  loading: boolean;
  error: string | null;
  fetchedData: EntrevistaResultado | null;
  onRetry: () => void;
}): ReactNode {
  if (!entrevistaId || entrevistaResultado) return null;
  if (loading) {
    return (
      <div className="px-4 sm:px-8 pt-8 flex flex-col gap-4 max-w-[1080px] mx-auto w-full">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 px-4 text-center">
        <p className="text-sm text-muted-foreground">Não foi possível carregar os resultados.</p>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Tentar novamente
        </Button>
      </div>
    );
  }
  if (fetchedData && isResultadoVazio(fetchedData)) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 px-4 text-center">
        <p className="text-sm text-muted-foreground">Esta pesquisa ainda não tem resultados disponíveis.</p>
      </div>
    );
  }
  return null;
}

/* ── Page ──────────────────────────────────────────────── */

export function ResearchView() {
  const { entrevistaId: entrevistaIdParam } = useParams<{ entrevistaId?: string }>();
  const { review, setReview, entrevistaResultado } = useReview();
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  const isMobile = useIsMobile();
  const [activeTab, setActiveTab] = useState<"sintese" | "dashboard" | "respostas">("sintese");
  const [activeBlock, setActiveBlock] = useState<BlockId>("demographic");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [editAlertOpen, setEditAlertOpen] = useState(false);
  const [questionsGroupId, setQuestionsGroupId] = useState<string | null>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const [openBlocksByGroup, setOpenBlocksByGroup] = useState<Record<string, string[]>>({});

  // Içado do JSX: dentro do `map` o `onOpenBlocksChange` já era o 4º nível e o
  // updater do `setState` virava o 5º depois da extração do corpo — typescript:S2004.
  const setGroupBlocks = useCallback((groupId: string, values: string[]) => {
    setOpenBlocksByGroup((prev) => ({ ...prev, [groupId]: values }));
  }, []);
  const [pendingScrollTitle, setPendingScrollTitle] = useState<string | null>(null);
  const hydratedRef = useRef<string | null>(null);

  // Acesso direto pela URL (ou reload): o ReviewContext é em memória e não foi
  // populado pelo clique da Home (handleOpenResearch → hydrateReviewForResultados).
  // Sem `review`, os grupos caíam nos placeholders "Jovens Urbanos"/"Profissionais
  // Sênior" e a síntese aparecia duplicada. Aqui hidratamos o review a partir do
  // detalhe da entrevista, espelhando o fluxo da Home. Em erro, degradamos para o
  // grupo único derivado de `data.nome` (fallback do useMemo `groups`).
  //
  // Hidrata também quando o review em memória é de OUTRA pesquisa (sobra de uma
  // navegação anterior): sem isso as tabs do header seguiam a fase dele e o
  // "Questionário" ficava desabilitado no resultado aberto pela URL. A chave do
  // ref inclui o cliente e só fica gravada no sucesso: uma busca que falhou (ex.
  // antes de o cliente em contexto resolver) é refeita quando o escopo muda.
  const reviewDestaPesquisa = review?.entrevistaId === entrevistaIdParam;
  useEffect(() => {
    if (!entrevistaIdParam || reviewDestaPesquisa) return;
    const chave = `${entrevistaIdParam}|${currentTenantId ?? ""}`;
    if (hydratedRef.current === chave) return;
    hydratedRef.current = chave;
    let cancelled = false;
    fetchEntrevista(entrevistaIdParam, accessToken, currentTenantId)
      .then((dto) => {
        if (!cancelled) setReview(hydrateReviewForResultados(dto));
      })
      .catch(() => {
        /* silencioso — os resultados reais (data) continuam sendo exibidos */
        if (hydratedRef.current === chave) hydratedRef.current = null;
      });
    return () => {
      cancelled = true;
    };
  }, [entrevistaIdParam, reviewDestaPesquisa, accessToken, currentTenantId, setReview]);

  const handleHighlightClick = (groupId: string, blocoTitulo: string) => {
    setOpenBlocksByGroup((prev) => {
      const current = prev[groupId] ?? [];
      return current.includes(blocoTitulo)
        ? prev
        : { ...prev, [groupId]: [...current, blocoTitulo] };
    });
    setPendingScrollTitle(blocoTitulo);
  };

  // Scroll até o bloco DEPOIS do accordion montar e da animação Radix começar.
  // Double RAF garante que `AccordionItem` já esteja no DOM expandido.
  useEffect(() => {
    if (!pendingScrollTitle) return;
    const id = blocoAnchorId(pendingScrollTitle);
    const raf1 = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
        setPendingScrollTitle(null);
      });
      return () => cancelAnimationFrame(raf2);
    });
    return () => cancelAnimationFrame(raf1);
  }, [pendingScrollTitle, openBlocksByGroup]);
  // Resultado real por entrevistaId (GET /resultados). Sem id → mock por grupo
  // ativo (jornada-mãe/dev). Durante o load real exibimos skeleton; em erro, retry.
  // Se entrevistaResultado estiver no contexto (recebido via SSE em T14),
  // usamos diretamente sem fetch. O GET é fallback (acesso direto à URL / refetch).
  const activeClusterId = review?.groups?.[0]?.id;
  // Sem grupo ativo (ou grupo sem mock próprio) a síntese cai em Mundo Livre.
  const mockFallback = RESULTADOS_POR_CLUSTER[activeClusterId ?? ""] ?? MOCK_RESULTADOS_MUNDO_LIVRE;
  const entrevistaId = entrevistaIdParam ?? review?.entrevistaId;
  const {
    data: fetchedData,
    loading: resultadosLoading,
    error: resultadosError,
    refetch: refetchResultados,
  } = useEntrevistaResultados(entrevistaResultado ? undefined : entrevistaId);
  // As respostas de cada persona chegam do backend sem ordem garantida; daqui
  // em diante (tela, PDF, downloads) elas seguem a ordem do roteiro.
  const roteiro = review?.questionnaireBlocks;
  const data = useMemo(
    () => ordenarRespostasPeloRoteiro(entrevistaResultado ?? fetchedData ?? mockFallback, roteiro),
    [entrevistaResultado, fetchedData, mockFallback, roteiro],
  );

  const objetivos = review?.objetivos ?? "Mapear comportamentos de compra online, preferências de pagamento e percepção de segurança digital entre diferentes perfis socioeconômicos.";
  const template = review?.template;
  // Referências estáveis: sem useMemo, o fallback `[]`/array literal seria
  // recriado a cada render, propagando identidade nova para o useMemo do
  // mobileTopbarAction → useSetTopbarActions → setActions → loop infinito.
  const contextFileNames = useMemo(() => review?.contextFileNames ?? [], [review?.contextFileNames]);
  // Uma entrevista mapeia para um único grupo (backend: `grupo` string; o
  // /resultados não tem grupos). Quando `review` não traz grupos (ex.: hidratação
  // ainda em curso ou entrevista sem grupo derivado), usamos um grupo único
  // rotulado pelo nome do resultado real — nunca os placeholders antigos.
  const groups = useMemo(
    () =>
      review?.groups?.length
        ? review.groups
        : [{ id: "entrevista", label: data.nome || "Resultado da pesquisa" }],
    [review?.groups, data.nome],
  );

  // Personas ativas na review — mesma lógica de AudienceView: participantes do
  // grupo ativo (ex.: as 20 personas de "Ouvintes Mundo Livre").
  const activeGroupIds = useMemo(() => groups.map((g) => g.id), [groups]);
  const activeUsers = useMemo(
    () => INITIAL_USERS.filter((u) => u.clusterId && activeGroupIds.includes(u.clusterId)),
    [activeGroupIds]
  );

  // Lista única de personas para TODA a UI que precisa de pessoas reais
  // (dashboard, sidebar de respostas, RespostasView, export). Ver resolveResearchUsers.
  const researchUsers = useMemo<PersonaProfile[]>(
    () => resolveResearchUsers(data, activeUsers),
    [data, activeUsers],
  );

  // Atributos do grupo ativo vindos de MOCK_PERSONA_GROUPS (lookup por id).
  // Review.groups carrega apenas { id, label }; a forma completa (AttributeChip)
  // vive no mock do catálogo de personas.
  const attributeChips = useMemo<AttributeChip[]>(
    () => resolveAttributeChips(data, activeClusterId, MOCK_PERSONA_GROUPS),
    [data, activeClusterId],
  );

  const chipsByBlock = useMemo(() => {
    const map: Record<BlockId, AttributeChip[]> = {
      demographic: [],
      contextual:  [],
      behavioral:  [],
    };
    for (const chip of attributeChips) {
      if (chip.category === "demographic" || chip.category === "contextual" || chip.category === "behavioral") {
        map[chip.category].push(chip);
      }
    }
    return map;
  }, [attributeChips]);

  const sidebarBlocks = useMemo(
    () => BLOCK_IDS.map((id) => ({ id, count: chipsByBlock[id].length })),
    [chipsByBlock],
  );

  const handleQuestionsChange = (groupId: string, questions: string[]) => {
    if (!review) return;
    setReview({
      ...review,
      groups: review.groups.map((g) =>
        g.id === groupId ? { ...g, questions } : g
      ),
    });
  };

  useEffect(() => {
    if (activeTab === "respostas" && selectedUserId === null && researchUsers.length > 0) {
      setSelectedUserId(researchUsers[0].id);
    }
  }, [activeTab, selectedUserId, researchUsers]);

  const selectedUser = selectedUserId !== null ? researchUsers.find((u) => u.id === selectedUserId) ?? null : null;
  const selectedUserIndex = selectedUser !== null ? researchUsers.findIndex((u) => u.id === selectedUser.id) : -1;

  // A Quali é recurso de Personas que o mjv-admin desliga por cliente: sem ela
  // o resultado segue legível, mas "Baixar" some — nas duas posições (header
  // em md+, topbar em mobile). Vale a
  // tool de PESQUISA do usuário, sem a de Personas (spec
  // `quali-edicao-pela-tool-de-pesquisa`, QED-05).
  const qualiEnabled = useCanUseFeature("pesquisa_quali");

  // Em mobile o Download migra pro topbar do AppLayout (slot via
  // useSetTopbarActions). Mesmo padrão do UsersView (/personas/selection)
  // — consistência visual: actions secundárias secundárias mobile no
  // topo direito, fora do PageHeader.
  const mobileTopbarAction = useMemo(
    () =>
      isMobile && qualiEnabled ? (
        <ResearchDownloadDropdown
          variant="topbar"
          data={data}
          users={researchUsers}
          reviewName={review?.name}
          template={template}
          objetivo={objetivos}
          contextFileNames={contextFileNames}
          groups={groups}
          groupObjectives={review?.groupObjectives}
        />
      ) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isMobile, qualiEnabled, data, researchUsers, review?.name, template, objetivos, contextFileNames, groups, review?.groupObjectives],
  );
  useSetTopbarActions(mobileTopbarAction);

  // Estados de carregamento/erro dos resultados reais (só quando há fetch em curso,
  // i.e., sem entrevistaResultado no contexto mas com entrevistaId). Ver
  // renderResultadosGate.
  const resultadosGate = renderResultadosGate({
    entrevistaId,
    entrevistaResultado,
    loading: resultadosLoading,
    error: resultadosError,
    fetchedData,
    onRetry: refetchResultados,
  });
  if (resultadosGate) return resultadosGate;

  // Conteúdo da aba ativa: síntese por grupo, dashboard ou respostas da persona.
  const renderTabContent = () => {
    if (activeTab === "sintese") {
      return (
        <div className="flex flex-col gap-6">
          {groups.map((g) => {
            const gObjective = review?.groupObjectives?.find((o) => o.groupId === g.id);
            return (
              <Card key={g.id} id={`group-section-${g.id}`} className="p-5 gap-5">
                <GroupHeader
                  label={g.label}
                  personaCount={data.stats?.personas ?? data.personas.length}
                  questionnaireBlocks={review?.questionnaireBlocks ?? MOCK_OUVINTES_BLOCKS}
                  objetivo={gObjective?.objetivo ?? objetivos}
                  templateText={template}
                  contextFileNames={gObjective?.contextFileNames ?? contextFileNames}
                  noBorder
                />
                {data.sintese_geral && (
                  <SinteseGeralCard
                    data={data.sintese_geral}
                    personas={data.personas}
                    onHighlightClick={(bloco) => handleHighlightClick(g.id, bloco)}
                  />
                )}
                <SinteseBlocos
                  data-sintese-blocos="true"
                  data={data}
                  openBlocks={openBlocksByGroup[g.id] ?? []}
                  onOpenBlocksChange={(values) => setGroupBlocks(g.id, values)}
                />
              </Card>
            );
          })}
        </div>
      );
    }
    if (activeTab === "dashboard") {
      return (
        <>
          {/* Mobile: pills horizontais pra escolher bloco. Desktop usa sidebar. */}
          <MobileBlockSelector
            blocks={sidebarBlocks}
            activeBlock={activeBlock}
            onSelectBlock={setActiveBlock}
            className="md:hidden mb-4"
          />
          <ResearchDashboard
            activeBlock={activeBlock}
            chipsByBlock={chipsByBlock}
            users={researchUsers}
          />
        </>
      );
    }
    return (
      <>
        {/* Mobile: scroll horizontal de mini-cards de persona. Desktop usa sidebar. */}
        <MobilePersonaSelector
          users={researchUsers}
          selectedUserId={selectedUserId}
          onSelectUser={setSelectedUserId}
          className="md:hidden mb-4 -mx-2 px-2"
        />
        {selectedUser ? (
          <RespostasView
            data={data}
            user={selectedUser}
            userIndex={selectedUserIndex}
            scrollRef={mainScrollRef}
          />
        ) : (
          <div className="flex items-center justify-center h-40">
            <p className="text-sm text-muted-foreground">
              Selecione uma persona para ver as respostas.
            </p>
          </div>
        )}
      </>
    );
  };

  return (
    <>
      <PageSidebarLayout
        // Mobile: sidebar oculta em TODOS os tabs. Navegação dos blocos
        // (dashboard) e personas (respostas) acontece via selectors inline
        // (MobileBlockSelector / MobilePersonaSelector) acima do conteúdo.
        // Sheet drawer custaria 2 taps + cognitive overhead pra cada switch.
        mobileSidebar="hidden"
        sidebar={
          <ResearchSidebar
            collapsed={activeTab === "sintese"}
            mode={activeTab === "respostas" ? "respostas" : "dashboard"}
            onTabChange={setActiveTab}
            activeUsers={researchUsers}
            selectedUserId={selectedUserId}
            onSelectUser={setSelectedUserId}
            blocks={sidebarBlocks}
            activeBlock={activeBlock}
            onSelectBlock={setActiveBlock}
          />
        }
      >
          <ScrollArea className="flex-1 h-0 min-h-0" ref={mainScrollRef}>
            <div className="px-4 sm:px-8 pt-8 pb-20">
              {/* Header — em mobile o Download vai pro topbar slot (acima).
                  PageHeader fica só com title em <md; em md+ tem "Baixar". */}
              <PageHeader
                title="Resultado da pesquisa"
                subtitle={undefined}
                actions={
                  qualiEnabled && (
                    <ResearchDownloadDropdown
                      className="hidden md:inline-flex"
                      data={data}
                      users={researchUsers}
                      reviewName={review?.name}
                      template={template}
                      objetivo={objetivos}
                      contextFileNames={contextFileNames}
                      groups={groups}
                      groupObjectives={review?.groupObjectives}
                    />
                  )
                }
              />

              <div className="flex items-end justify-between gap-2 mb-6 border-b border-border">
                  <Tabs
                    value={activeTab}
                    onValueChange={(v) => {
                      setActiveTab(v as typeof activeTab);
                      if (v !== "respostas") setSelectedUserId(null);
                    }}
                    className="-mb-px min-w-0"
                  >
                    <TabsList variant="underline" size="sm" overflow="scroll" className="border-b-0">
                      <TabsTrigger value="sintese">Síntese</TabsTrigger>
                      <TabsTrigger value="dashboard">Dados da amostra</TabsTrigger>
                      <TabsTrigger value="respostas" className="gap-1.5">
                        Respostas individuais
                        <Badge variant="secondary" className="text-[10px] tabular-nums px-1.5 py-0 h-4">
                          {data.stats?.personas ?? data.personas.length}
                        </Badge>
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
              </div>

              {/* Content */}
              {renderTabContent()}
            </div>
          </ScrollArea>

      </PageSidebarLayout>

      {/* ── Edit Alert ── */}
      <EditDataAlert open={editAlertOpen} onOpenChange={setEditAlertOpen} />

      {/* ── Group Questions Modal ── */}
      {questionsGroupId && (() => {
        const g = groups.find((gr) => gr.id === questionsGroupId);
        if (!g) return null;
        return (
          <GroupQuestionsModal
            open
            onOpenChange={(open) => { if (!open) setQuestionsGroupId(null); }}
            groupLabel={g.label}
            attributes={g.attributes ?? []}
            questions={g.questions ?? []}
            onQuestionsChange={(qs) => handleQuestionsChange(g.id, qs)}
          />
        );
      })()}
    </>
  );
}
