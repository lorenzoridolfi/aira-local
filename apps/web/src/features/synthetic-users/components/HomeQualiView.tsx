/**
 * HomeQualiView.tsx — Home page com listagem de pesquisas Quali (espelha HomePersonasView).
 */

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router";

import { Box, Plus } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { FilterToolbar } from "@aira/ui/components/filter-toolbar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { ViewModeToggle } from "@aira/ui/patterns/view-mode-toggle";
import { COPY } from "@/lib/ui/copy";
import { SyntheticUsersGrid } from "./SyntheticUsersGrid";
import { SelectionToolbar } from "./SelectionToolbar";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { SelectCustomerState } from "@/components/shared/SelectCustomerState";
import { MOCK_WORKSPACES } from "@/mocks"; // @mock
import { useAuth, useCanUseFeature, useIsMjvAdmin } from "@/providers/AuthProvider";
import { ApiError } from "@/lib/api";
import { baixarTexto } from "@/components/shared/arquivos/baixar";
import type { QualiCardData } from "@/features/research/components/QualiCard";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import { useReview } from "@/providers/ReviewContext";
import { toast } from "sonner";
import {
  deleteEntrevista,
  exportarRelatorioLlmPesquisa,
  fetchEntrevista,
  hydrateReviewFromEntrevista,
  hydrateReviewForResultados,
  updateEntrevista,
} from "@/features/research/services/entrevistas-api";
import { useEntrevistas } from "@/features/research/hooks/use-entrevistas";
import {
  baixarPesquisa,
  PesquisaSemResultado,
  type PdfDaPesquisa,
} from "@/features/research/lib/baixar-pesquisa";

const LLM_REPORT_FAIL = "Não foi possível exportar o relatório. Tente novamente.";

export function HomeQualiView() {
  const navigate = useNavigate();
  const location = useLocation();
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  const { deferred } = useTenantScope();
  const { setReview } = useReview();
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const { data: allResearches, loading: isLoading, error, refetch } = useEntrevistas();
  // A Quali é recurso de Personas que o mjv-admin desliga por cliente: a tela
  // fica, e o que cria pesquisa (botão e card "Criar novo") e o "Apagar" do
  // card somem. Vem
  // da sessão, e não do `tools_enabled` pelo `useTenantToolEnabled`, que para
  // o usuário do cliente não tem a lista de clientes e sempre dizia "ligada".
  //
  // A flag é a tool de PESQUISA do usuário, sem a de Personas: desligada, a
  // área fica em modo leitura e o resultado segue abrindo (spec
  // `quali-edicao-pela-tool-de-pesquisa`, QED-03).
  const qualiEnabled = useCanUseFeature("pesquisa_quali");

  useEffect(() => {
    const state = location.state as { selectedIds?: string[] } | null;
    if (state?.selectedIds?.length) {
      setSelectedIds(new Set(state.selectedIds));
      window.history.replaceState({}, "");
    }
  }, [location.state]);

  const toggleSelection = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /**
   * Apaga (soft-delete) uma pesquisa e refaz a listagem. Erros são propagados
   * para o card tratar (toast/loading no modal de confirmação).
   */
  const handleDeleteResearch = useCallback(
    async (id: string) => {
      await deleteEntrevista(id, accessToken, currentTenantId);
      refetch();
    },
    [accessToken, currentTenantId, refetch],
  );

  /** Gera o PDF escolhido no card, sem abrir o resultado. */
  const handleDownloadResearch = useCallback(
    async (id: string, tipo: PdfDaPesquisa) => {
      toast.info("Gerando PDF…");
      try {
        await baixarPesquisa(id, tipo, accessToken, currentTenantId);
      } catch (err) {
        if (err instanceof PesquisaSemResultado) {
          toast.info("A pesquisa ainda não tem respostas para baixar.");
        } else {
          toast.error("Não foi possível baixar a pesquisa. Tente novamente.");
        }
      }
    },
    [accessToken, currentTenantId],
  );

  // Relatório de uso da LLM da pesquisa (spec `api-personas-relatorio-llm-pesquisa`,
  // PRP-09/10): só o mjv-admin vê o item, como no card do grupo. Ref, e não estado, na
  // trava: ela precisa valer já no segundo clique, antes de qualquer re-render. O 404 traz
  // o motivo no `detail` (ex.: pesquisa sem chamadas registradas) e vai direto para o toast.
  const isMjvAdmin = useIsMjvAdmin();
  const exportingRef = useRef(new Set<string>());
  const exportLlmReport = useCallback(
    async (research: QualiCardData) => {
      if (exportingRef.current.has(research.id)) return;
      exportingRef.current.add(research.id);
      try {
        const { filename, conteudo } = await exportarRelatorioLlmPesquisa(
          research.id,
          accessToken,
          currentTenantId,
        );
        baixarTexto(filename, conteudo, "text/markdown");
      } catch (err) {
        const detail = err instanceof ApiError && err.status === 404 ? err.message : "";
        toast.error(detail || LLM_REPORT_FAIL);
      } finally {
        exportingRef.current.delete(research.id);
      }
    },
    [accessToken, currentTenantId],
  );

  /** Grava a tag da pesquisa e refaz a lista, que não tem SSE como a dos grupos. */
  const handleChangeResearchTags = useCallback(
    async (id: string, tags: string[]) => {
      try {
        await updateEntrevista(id, { tags }, accessToken, currentTenantId);
      } catch {
        toast.error("Não foi possível salvar a tag. Tente novamente.");
        return;
      }
      toast.success(tags.length ? "Tag salva" : "Tag removida");
      refetch();
    },
    [accessToken, currentTenantId, refetch],
  );

  /**
   * Abre uma pesquisa no wizard em modo edição: busca o detalhe, hidrata o
   * ReviewContext e navega para o setup. Em erro, avisa e permanece na lista.
   * Com a Quali desligada o setup está fechado (`RequireFeature`), então diz o
   * motivo aqui em vez de buscar o detalhe para tomar o redirect.
   */
  const handleEditResearch = useCallback(
    async (id: string) => {
      if (!qualiEnabled) {
        toast.info(COPY.revoked.quali);
        return;
      }
      try {
        const dto = await fetchEntrevista(id, accessToken, currentTenantId);
        setReview(hydrateReviewFromEntrevista(dto));
        navigate("/quali/setup");
      } catch {
        toast.error("Não foi possível abrir a pesquisa para edição.");
      }
    },
    [accessToken, currentTenantId, navigate, qualiEnabled, setReview],
  );

  /**
   * Abre o resultado real de uma pesquisa: busca o detalhe, hidrata o
   * ReviewContext com phase "interviews" e navega para /quali/research.
   * Em erro, avisa e permanece na lista.
   */
  const handleOpenResearch = useCallback(
    async (id: string): Promise<void> => {
      try {
        const dto = await fetchEntrevista(id, accessToken, currentTenantId);
        setReview(hydrateReviewForResultados(dto));
        navigate(`/quali/${id}/research`);
      } catch {
        toast.error("Não foi possível abrir a pesquisa.");
      }
    },
    [accessToken, currentTenantId, navigate, setReview],
  );

  const researches = useMemo(() => {
    let result = allResearches ?? [];
    if (search) {
      const q = search.toLowerCase();
      result = result.filter((r) => r.title.toLowerCase().includes(q));
    }
    return result;
  }, [allResearches, search]);

  const hasFilters = !!search;

  const clearFilters = () => {
    setSearch("");
  };

  // Corpo da home: cliente pendente, erro ou a grade de pesquisas. A lista vazia
  // também é a grade: o card "Criar novo" é o convite a começar.
  const renderConteudo = () => {
    // mjv-admin sem cliente: o `useEntrevistas` nem buscou, então o vazio normal
    // mentiria sobre o motivo da lista estar sem nada.
    if (deferred) {
      return <SelectCustomerState areaName="pesquisas" />;
    }
    if (error) {
      return (
        <div className="mt-12 flex flex-col items-center gap-3 text-center">
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" size="sm" onClick={refetch}>
            Tentar novamente
          </Button>
        </div>
      );
    }
    return (
      <SyntheticUsersGrid
        clusters={[]}
        isLoading={isLoading}
        onDeleteRun={async () => {}}
        // Sem a Quali, "Apagar" some do card junto com "Criar novo".
        onDeleteResearch={qualiEnabled ? handleDeleteResearch : undefined}
        // Baixar só lê; a tag, como o Apagar, mexe na pesquisa e some sem a Quali.
        onDownloadResearch={handleDownloadResearch}
        onChangeResearchTags={qualiEnabled ? handleChangeResearchTags : undefined}
        onEditResearch={handleEditResearch}
        onOpenResearch={handleOpenResearch}
        // Leitura, não edição: independe da tool de pesquisa; só o papel conta.
        onExportResearchLlmReport={
          isMjvAdmin ? (research) => { void exportLlmReport(research); } : undefined
        }
        // A lista não tem o card "Criar novo"; vazia, ela ficaria sem nada.
        viewMode={researches.length === 0 ? "grid" : viewMode}
        selectedIds={selectedIds}
        onToggleSelection={toggleSelection}
        showClusters={false}
        showQuali={true}
        researches={researches}
        showCreateNewCard={qualiEnabled}
        // Sem a tool de pesquisa o checkbox some do card e da linha (e a barra de
        // seleção junto, abaixo): a linha passa a abrir o resultado.
        selectable={qualiEnabled}
        onCreateNew={() => navigate("/quali/setup")}
      />
    );
  };

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="px-4 pt-4 sm:pt-[96px] pb-12 max-w-[1080px] mx-auto w-full">
          {/* Page header */}
          <PageHeader
            title="Pesquisas Quali"
            actions={
              qualiEnabled && selectedIds.size > 0 && (
                <SelectionToolbar
                  count={selectedIds.size}
                  countLabel={`${selectedIds.size} selecionadas`}
                >
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" className="shadow-sm">
                        <Box className="h-4 w-4" />
                        Enviar a um espaço
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent size="xs" align="end" className="w-56">
                      <DropdownMenuItem onSelect={() => navigate("/workspaces")}>
                        <Plus className="h-4 w-4" />
                        Criar novo
                      </DropdownMenuItem>
                      {MOCK_WORKSPACES.length > 0 && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
                            Espaços existentes
                          </DropdownMenuLabel>
                          {MOCK_WORKSPACES.map((ws) => (
                            <DropdownMenuItem
                              key={ws.id}
                              onSelect={() => navigate(`/workspaces/${ws.id}`)}
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: ws.color }}
                              />
                              {ws.name}
                            </DropdownMenuItem>
                          ))}
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </SelectionToolbar>
              )
            }
          />

          {/* Filters */}
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            actions={
              <>
                {qualiEnabled && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate("/quali/setup")}
                    className="gap-1.5"
                  >
                    <Plus className="size-3.5" />
                    Criar novo
                  </Button>
                )}
                <ViewModeToggle viewMode={viewMode} onViewModeChange={setViewMode} />
              </>
            }
          />

          {/* Content */}
          {renderConteudo()}
        </div>
      </div>
    </div>
  );
}
