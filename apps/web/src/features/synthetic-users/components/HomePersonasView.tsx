/**
 * HomePersonasView.tsx — Home page com listagem de personas
 */

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router";

import { ClipboardPen, Plus } from "lucide-react";
import { DestructiveConfirmDialog } from "@/components/shared/DestructiveConfirmDialog";
import { SelectCustomerState } from "@/components/shared/SelectCustomerState";
import type { PersonaGroup } from "../types";
import { Button } from "@aira/ui/components/button";
import { FilterToolbar } from "@aira/ui/components/filter-toolbar";
import { ViewModeToggle } from "@aira/ui/patterns/view-mode-toggle";
import { toast } from "sonner";
import { ApiError } from "@/lib/api";
import { SyntheticUsersGrid, getGroupCount } from "./SyntheticUsersGrid";
import { SyntheticUsersEmptyState } from "./SyntheticUsersEmptyState";
import { SelectionToolbar } from "./SelectionToolbar";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { personasApi } from "../services/personas-api";
import { useAuth, useCanUseFeature, useIsMjvAdmin } from "@/providers/AuthProvider";
import { baixarTexto } from "@/components/shared/arquivos/baixar";
import { usePersonaGruposContext } from "@/providers/PersonaGruposProvider";
import { useTenantScope } from "@/providers/TenantProvider";

const LLM_REPORT_FAIL = "Não foi possível exportar o relatório. Tente novamente.";

export function HomePersonasView() {
  const navigate = useNavigate();
  const location = useLocation();
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const { accessToken } = useAuth();
  // A área abre pelo tenant (RequireTenantTool); a tool do USUÁRIO desligada deixa
  // a tela em modo leitura: sem criar, apagar, baixar nem levar à pesquisa
  // (spec `personas-somente-leitura-tool-do-usuario`, PRO-06..10).
  const podeEditar = useCanUseFeature("personas_sinteticas");
  // A seleção de grupos (checkbox do card e da linha) só serve para levá-los a
  // uma pesquisa: aparece com a tool de pesquisa do usuário ligada, e some junto
  // com o "Iniciar Pesquisa Quali". O setup exige as duas tools (App.tsx).
  const qualiEnabled = useCanUseFeature("pesquisa_quali");
  const podeIniciarPesquisa = podeEditar && qualiEnabled;
  // Grupos vêm do Context compartilhado (fetch único, alimentado via SSE);
  // o grid se auto-alimenta do mesmo Context, não recebe mais `grupos` por prop.
  const { grupos, loading: gruposLoading, error: gruposError } = usePersonaGruposContext();
  // `customerHeaders` carimba o cliente selecionado nas MUTAÇÕES. A lista vem do
  // stream, que já é escopado por cliente — sem o mesmo escopo aqui, a exclusão
  // sai no tenant de origem do usuário MJV e volta 404 para um grupo que está
  // visível na tela.
  const { deferred, customerHeaders } = useTenantScope();
  const [search, setSearch] = useState('');
  const filteredGrupos = useMemo(() => {
    if (!search) return grupos;
    const q = search.toLowerCase();
    return grupos.filter(
      (g) => g.label.toLowerCase().includes(q) || g.description.toLowerCase().includes(q),
    );
  }, [grupos, search]);
  const [deletingCluster, setDeletingCluster] = useState<PersonaGroup | null>(null);

  // Relatório de uso da LLM da geração do grupo (spec `api-personas-relatorio-uso-llm`,
  // PRL-22/23): só o mjv-admin vê o item. Ref, e não estado, na trava: ela precisa valer já
  // no segundo clique, antes de qualquer re-render. O 404 traz o motivo no `detail` (ex.:
  // grupo sem chamadas registradas) e vai direto para o toast.
  const isMjvAdmin = useIsMjvAdmin();
  const exportingRef = useRef(new Set<string>());
  const exportLlmReport = useCallback(
    async (cluster: PersonaGroup) => {
      if (exportingRef.current.has(cluster.id)) return;
      exportingRef.current.add(cluster.id);
      try {
        const { filename, conteudo } = await personasApi.exportarRelatorioLlm(
          accessToken,
          cluster.id,
          customerHeaders,
        );
        baixarTexto(filename, conteudo, "text/markdown");
      } catch (err) {
        const detail = err instanceof ApiError && err.status === 404 ? err.message : "";
        toast.error(detail || LLM_REPORT_FAIL);
      } finally {
        exportingRef.current.delete(cluster.id);
      }
    },
    [accessToken, customerHeaders],
  );

  // Pre-select groups coming from /personas "Salvar selecionados"
  useEffect(() => {
    const state = location.state as { selectedGroupIds?: string[] } | null;
    if (state?.selectedGroupIds?.length) {
      setSelectedIds(new Set(state.selectedGroupIds));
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

  const allClusters = grupos;

  // Filtragem client-side local ao componente (`filteredGrupos`).
  const clusters = filteredGrupos;

  const hasFilters = !!search;

  const clearFilters = () => {
    setSearch("");
  };

  // Corpo da home: cliente pendente, erro, vazio (só depois de carregar) ou a
  // grade de grupos.
  const renderConteudo = () => {
    // Precede tudo: sem cliente o provider nem busca, então "nenhum grupo" e
    // "carregando" seriam ambos mentira sobre o motivo da tela estar vazia.
    if (deferred) {
      return <SelectCustomerState areaName="grupos de personas" />;
    }
    if (gruposError) {
      return (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <p className="text-sm text-muted-foreground">Erro ao carregar personas</p>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>Tentar novamente</Button>
        </div>
      );
    }
    if (clusters.length === 0 && !gruposLoading) {
      return (
        <SyntheticUsersEmptyState
          hasFilters={hasFilters}
          onClearFilters={clearFilters}
          isConfigured={true}
          onOpenSettings={podeEditar ? () => {} : undefined}
          onRunRadar={() => {}}
        />
      );
    }
    return (
      <SyntheticUsersGrid
        clusters={clusters}
        isLoading={gruposLoading}
        onDeleteRun={(cluster) => setDeletingCluster(cluster)}
        onDeletePersona={podeEditar ? async (id) => {
          try {
            await personasApi.deletePersona(accessToken, id, customerHeaders);
          } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
              toast.error("Não é possível excluir a persona enquanto houver pesquisas em andamento.");
            } else {
              toast.error("Erro ao excluir persona.");
            }
          }
        } : undefined}
        savedIds={new Set()}
        viewMode={viewMode}
        selectedIds={selectedIds}
        onToggleSelection={toggleSelection}
        showCreateNewCard={podeEditar}
        itemActions={podeEditar ? "full" : "view-only"}
        canDownloadPersona={podeEditar}
        selectable={podeIniciarPesquisa}
        onExportLlmReport={isMjvAdmin ? (cluster) => { void exportLlmReport(cluster); } : undefined}
      />
    );
  };

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="px-4 pt-4 sm:pt-[96px] pb-12 max-w-[1080px] mx-auto w-full">
          {/* Page header */}
          <PageHeader
            title="Minhas personas"
            actions={podeIniciarPesquisa && selectedIds.size > 0 && (
              <SelectionToolbar
                count={selectedIds.size}
                countLabel={`${Array.from(selectedIds).reduce((sum, id) => {
                  const g = allClusters.find((c) => c.id === id);
                  return sum + (g ? getGroupCount(g) : 0);
                }, 0)} selecionados`}
              >
                <Button size="sm" className="shadow-sm" onClick={() => {
                  navigate("/quali/setup", {
                    state: {
                      preSelectedGroupIds: Array.from(selectedIds),
                      startAt: "template",
                    },
                  });
                }}>
                  <ClipboardPen className="h-4 w-4" />
                  Iniciar Pesquisa Quali
                </Button>
              </SelectionToolbar>
            )}
          />

          {/* Filters */}
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            actions={
              <>
                {podeEditar && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate("/personas/briefing", { state: { startAt: "briefing" } })}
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

      <DestructiveConfirmDialog
        open={!!deletingCluster}
        onOpenChange={(open) => { if (!open) setDeletingCluster(null); }}
        title="Excluir grupo?"
        description={
          <>
            <strong>{deletingCluster?.label}</strong> e suas{" "}
            <strong>{deletingCluster?.persona_ids?.length ?? 0} personas</strong> serão removidas permanentemente.
          </>
        }
        onConfirm={async () => {
          if (!deletingCluster) return;
          try {
            // O GRUPO sai primeiro, de propósito. Na ordem inversa, um 404/409 na
            // exclusão do grupo chegava depois das personas já terem sido apagadas:
            // o usuário via "Erro ao excluir grupo" e tinha perdido as personas
            // mesmo assim. As duas rotas aplicam a MESMA guarda de pesquisa ativa
            // (409), então falhar no grupo agora aborta antes de destruir nada.
            // Excluir o grupo desassocia as personas (não as apaga); a exclusão em
            // lote abaixo age sobre ids explícitos, então não depende do vínculo.
            await personasApi.deleteGrupo(accessToken, deletingCluster.id, customerHeaders);
            if (deletingCluster.persona_ids?.length) {
              await personasApi.deletePersonaBulk(
                accessToken,
                { ids: deletingCluster.persona_ids },
                customerHeaders,
              );
            }
            toast.success("Grupo excluído");
          } catch (err) {

            if (err instanceof ApiError && err.status === 409) {
              toast.error("Não é possível excluir o grupo enquanto houver pesquisas em andamento.");
            } else {
              toast.error("Erro ao excluir grupo.");
            }
          } finally {
            setDeletingCluster(null);
          }
        }}
      />
    </div>
  );
}
