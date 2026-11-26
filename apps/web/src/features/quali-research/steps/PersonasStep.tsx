import { useState } from "react";
import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { FilterToolbar } from "@aira/ui/components/filter-toolbar";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { ViewModeToggle } from "@aira/ui/patterns/view-mode-toggle";
import { SyntheticUsersGrid } from "@/features/synthetic-users/components/SyntheticUsersGrid";
import { SyntheticUsersEmptyState } from "@/features/synthetic-users/components/SyntheticUsersEmptyState";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import { useReview } from "@/providers/ReviewContext";
import { useCanUseFeature } from "@/providers/AuthProvider";

interface PersonasStepProps {
  clusters: PersonaGroup[];
  grupos: PersonaGroup[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  selectedIds: Set<string>;
  onSelect: (id: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
}

export function PersonasStep({
  clusters,
  grupos,
  isLoading,
  error,
  onRetry,
  selectedIds,
  onSelect,
  search,
  onSearchChange,
}: PersonasStepProps) {
  const navigate = useNavigate();
  const { review, setReview } = useReview();
  // "Criar novo" leva ao briefing de Personas, que exige a tool de Personas do
  // usuário: sem ela o atalho some (spec `quali-edicao-pela-tool-de-pesquisa`,
  // QED-06). O resto do passo segue a tool de pesquisa (guard do setup).
  const podeCriarPersonas = useCanUseFeature("personas_sinteticas");
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");

  // Corpo da etapa: erro, vazio (só depois de carregar) ou a grade de personas.
  const renderConteudo = () => {
    if (error) {
      return (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <p className="text-sm text-muted-foreground">Erro ao carregar personas</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Tentar novamente
          </Button>
        </div>
      );
    }
    if (clusters.length === 0 && !isLoading) {
      return (
        <SyntheticUsersEmptyState
          hasFilters={!!search}
          onClearFilters={() => onSearchChange("")}
          isConfigured={true}
          onOpenSettings={podeCriarPersonas ? () => {} : undefined}
          onRunRadar={() => {}}
        />
      );
    }
    return (
      <SyntheticUsersGrid
        clusters={clusters}
        isLoading={isLoading}
        onDeleteRun={async () => {}}
        savedIds={new Set(["1", "4"])}
        viewMode={viewMode}
        selectedIds={selectedIds}
        onToggleSelection={onSelect}
        onItemClick={(cluster) => onSelect(cluster.id)}
        itemActions="view-only"
      />
    );
  };

  return (
    <ScrollArea className="flex-1 h-0 min-h-0">
      <div className="px-4 sm:px-8 pt-8 pb-20">
        <PageHeader title="Selecione as personas para a Pesquisa" subtitle={undefined} />

        <FilterToolbar
          search={search}
          onSearchChange={onSearchChange}
          actions={
            <>
              {podeCriarPersonas && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (review) setReview({ ...review, returnTo: "/quali/setup" });
                    navigate("/personas/briefing", { state: { startAt: "briefing" } });
                  }}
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

        {renderConteudo()}
      </div>
    </ScrollArea>
  );
}
