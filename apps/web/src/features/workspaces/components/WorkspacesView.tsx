import { useState, useMemo } from "react";
import { useNavigate } from "react-router";
import { Search, X } from "lucide-react";
import { Input } from "@aira/ui/components/input";
import { Button } from "@aira/ui/components/button";
import { Skeleton } from "@aira/ui/components/skeleton";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { SelectCustomerState } from "@/components/shared/SelectCustomerState";
import { useTenantScope } from "@/providers/TenantProvider";
import { useWorkspaces } from "../hooks/use-workspaces";
import { WorkspaceCard } from "./WorkspaceCard";
import { CreateNewCard } from "./CreateNewCard";
import { CreateWorkspaceModal } from "./CreateWorkspaceModal";
import type { Workspace } from "../types";

const WORKSPACE_SKELETON_KEYS = Array.from({ length: 5 }, (_, i) => `workspace-skeleton-${i}`);

export function WorkspacesView() {
  const navigate = useNavigate();
  const { workspaces, loading, create, update, remove } = useWorkspaces();
  // mjv-admin sem cliente escolhido: `useWorkspaces` não busca.
  const { deferred } = useTenantScope();
  const [createOpen, setCreateOpen] = useState(false);
  const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(null);
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search) return workspaces;
    const q = search.toLowerCase();
    return workspaces.filter(
      (ws) =>
        ws.name.toLowerCase().includes(q) ||
        ws.challenge?.toLowerCase().includes(q) ||
        ws.description?.toLowerCase().includes(q)
    );
  }, [workspaces, search]);

  const hasFilters = !!search;

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="px-4 pt-4 sm:pt-[96px] pb-12 max-w-[1080px] mx-auto w-full">
          {/* Page header */}
          <PageHeader title="Espaços" />

          {/* Filters */}
          <div className="flex flex-col gap-3 mb-6">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Buscar..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 bg-transparent"
                />
              </div>
              <div className="flex items-center gap-2 ml-auto">
                {hasFilters && (
                  <Button variant="ghost" size="sm" onClick={() => setSearch("")} className="gap-1.5 text-muted-foreground">
                    <X className="w-3.5 h-3.5" />
                    Limpar
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Content — cliente pendente precede carregando e vazio (MTFG-08):
              com `deferred` o hook nem busca, então tanto o esqueleto quanto
              "nenhum espaço encontrado" mentiriam sobre o motivo da tela vazia. */}
          {deferred ? (
            <SelectCustomerState areaName="espaços" />
          ) : loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 auto-rows-fr">
              {WORKSPACE_SKELETON_KEYS.map((key) => (
                <div key={key} className="rounded-lg border border-border p-4 pt-6 flex flex-col items-start h-full">
                  <Skeleton className="size-12 rounded mb-3" />
                  <Skeleton className="h-4 w-3/4 rounded" />
                  <Skeleton className="h-3 w-1/2 rounded mt-auto pt-2" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 auto-rows-fr">
              <CreateNewCard onOpen={() => setCreateOpen(true)} />
              {filtered.map((ws) => (
                <WorkspaceCard
                  key={ws.id}
                  workspace={ws}
                  onClick={() => navigate(`/workspaces/${ws.id}`)}
                  onEdit={() => setEditingWorkspace(ws)}
                  onDelete={() => remove(ws.id)}
                  timeAgo={new Date(ws.updated_at).toLocaleDateString("pt-BR")}
                />
              ))}
            </div>
          )}

          {/* Empty state */}
          {!deferred && !loading && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <p className="text-muted-foreground mb-2">
                Nenhum espaço encontrado
              </p>
              <p className="text-sm text-muted-foreground/70">
                {search
                  ? `Não há resultados para "${search}"`
                  : "Crie um novo espaço para começar"}
              </p>
            </div>
          )}
        </div>
      </div>

      <CreateWorkspaceModal open={createOpen} onOpenChange={setCreateOpen} onCreate={create} />
      <CreateWorkspaceModal
        open={!!editingWorkspace}
        onOpenChange={(open) => { if (!open) setEditingWorkspace(null); }}
        onCreate={create}
        workspace={editingWorkspace}
        onUpdate={async (input) => {
          if (!editingWorkspace) return;
          await update(editingWorkspace.id, {
            name: input.name ?? editingWorkspace.name,
            icon: input.icon ?? editingWorkspace.icon,
            color: input.color ?? editingWorkspace.color,
            context: input.custom_instructions ?? null,
          });
          setEditingWorkspace(null);
        }}
      />
    </div>
  );
}
