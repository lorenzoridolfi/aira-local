/**
 * SyntheticUsersGrid.tsx — Standalone (no react-router)
 */

import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { MoreVertical, Send, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import {
  ResponsiveAlertDialog,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogTitle,
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@/components/shared/responsive-modal";
import { CreateNewCard } from "@/components/shared/CreateNewCard";
import { CollectionGrid, CollectionGridSkeleton } from "@/components/shared/CollectionCard";
import { PersonaCard } from "./PersonaCard";
import { PersonaListItem } from "./PersonaListItem";
import { PersonaExplorerModal } from "./PersonaExplorerModal";
import type { GroupPatch } from "./GroupOverview";
import { QualiCard, QualiListItem, type QualiCardData } from "@/features/research/components/QualiCard";
import type { PdfDaPesquisa } from "@/features/research/lib/baixar-pesquisa";
import { ComingSoonItem } from "@/components/shared/ComingSoonItem";
import { usePersonas } from "../hooks/use-personas";
import { usePersonaGruposContext } from "@/providers/PersonaGruposProvider";
import { useReview, type ReviewState, type ReviewGroup } from "@/providers/ReviewContext";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { exportGroupPDF } from "@/lib/export-persona";
import { personasApi } from "../services/personas-api";

import type { PersonaGroup } from "@/features/synthetic-users/types";

export { getGroupCount } from "./persona-card-helpers";

/**
 * Converte um PersonaGroup (card de /personas) em ReviewState para o
 * ReviewContext. Garante que /personas/selection filtre personas pelo clusterId
 * correto quando o usuário clica num card específico.
 */
function buildReviewStateFromCluster(cluster: PersonaGroup, current: ReviewState | null): ReviewState {
  const group: ReviewGroup = {
    id: cluster.id,
    label: cluster.label,
    description: cluster.description,
    attributes: cluster.attributes?.map((a) => ({ label: a.label, value: String(a.value) })),
  };
  return {
    name: cluster.briefing?.name ?? cluster.label,
    descricao: cluster.description,
    objetivos: cluster.briefing?.objetivos ?? current?.objetivos ?? "",
    template: cluster.briefing?.template ?? current?.template,
    contextFileNames: cluster.briefing?.contextFileNames ?? current?.contextFileNames,
    participantes: cluster.participantes ?? cluster.sample_count ?? cluster.persona_ids?.length ?? 0,
    groups: [group],
    questionnaireBlocks: current?.questionnaireBlocks,
    phase: current?.phase ?? "personas",
    returnTo: current?.returnTo,
  };
}

interface SyntheticUsersGridProps {
  clusters: PersonaGroup[];
  isLoading: boolean;
  onDeleteRun: (cluster: PersonaGroup) => void;
  onDeletePersona?: (personaId: string) => Promise<void>;
  savedIds?: Set<string>;
  viewMode?: "grid" | "list";
  selectedIds: Set<string>;
  onToggleSelection: (id: string) => void;
  showClusters?: boolean;
  showQuali?: boolean;
  researches?: QualiCardData[];
  showCreateNewCard?: boolean;
  /** Custom handler for the dashed CreateNewCard. Falls back to opening the
   * persona create modal when omitted (default /personas behavior). */
  onCreateNew?: () => void;
  /** Quando true, CreateNewCard renderiza disabled (refletindo featureFlag
   *  global do tenant). */
  createDisabled?: boolean;
  /** Tooltip mostrado quando createDisabled. */
  createDisabledReason?: string;
  onItemClick?: (cluster: PersonaGroup) => void;
  /** "view-only" hides edit/delete actions on persona items (used in /quali/setup). */
  itemActions?: "full" | "view-only";
  /** False oculta o "Baixar" do perfil no PersonaExplorerModal (Personas em modo leitura). */
  canDownloadPersona?: boolean;
  /** False oculta o checkbox de seleção de grupos e pesquisas (card e linha).
   *  Segue a tool de pesquisa do usuário. Default true. */
  selectable?: boolean;
  /** Apaga (soft-delete) uma pesquisa quali. Erros são propagados ao card. */
  onDeleteResearch?: (id: string) => Promise<void>;
  /** Abre uma pesquisa quali em modo edição no wizard. */
  onEditResearch?: (id: string) => void | Promise<void>;
  /** Abre o resultado real de uma pesquisa quali (phase "interviews"). */
  onOpenResearch?: (id: string) => Promise<void>;
  /** Baixa o PDF de uma pesquisa sem abrir o resultado. */
  onDownloadResearch?: (id: string, tipo: PdfDaPesquisa) => void;
  /** Troca a tag de uma pesquisa (`[]` tira a tag). */
  onChangeResearchTags?: (id: string, tags: string[]) => void;
  /** Exporta o relatório de uso da LLM do grupo (item do ⋮ do card). Só `mjv-admin`: sem
   *  o handler o item não aparece. Independe de `itemActions` — é leitura, não edição. */
  onExportLlmReport?: (cluster: PersonaGroup) => void;
  /** Exporta o relatório de uso da LLM da pesquisa (item do ⋮ do QualiCard). Só
   *  `mjv-admin`: sem o handler o item não aparece. */
  onExportResearchLlmReport?: (research: QualiCardData) => void;
}


function truncateToMinute(isoString: string | Date | undefined): string {
  if (!isoString) return "unknown";
  const d = typeof isoString === "string" ? new Date(isoString) : isoString;
  if (Number.isNaN(d.getTime())) return "unknown";
  return d.toISOString().slice(0, 16);
}

function formatRunLabel(isoMinute: string): string {
  if (isoMinute === "unknown") return "Sem data";
  const d = new Date(isoMinute + ":00Z");
  if (Number.isNaN(d.getTime())) return "Sem data";
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface RunGroup {
  key: string;
  label: string;
  clusters: PersonaGroup[];
}

function groupByRun(clusters: PersonaGroup[]): RunGroup[] {
  const map = new Map<string, PersonaGroup[]>();
  for (const c of clusters) {
    const key = truncateToMinute(c.generated_at ?? c.created_at);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(c);
  }
  return Array.from(map.entries())
    .map(([key, items]) => ({ key, label: formatRunLabel(key), clusters: items }))
    .sort((a, b) => b.key.localeCompare(a.key));
}

interface RunGroupHeaderProps {
  group: RunGroup;
  runNumber: number;
  /** Apaga o disparo inteiro. Handlers async são suportados: o `await` no
   *  `handleDelete` depende disso para o catch/finally cobrirem a rejeição. */
  onDelete: () => void | Promise<void>;
}

function RunGroupHeader({ group, runNumber, onDelete }: RunGroupHeaderProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete();
      toast.success(`Disparo ${runNumber} removido`, {
        description: `${group.clusters.length} cards excluídos.`,
      });
    } catch {
      toast.error("Erro ao apagar disparo");
    } finally {
      setIsDeleting(false);
      setConfirmOpen(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 bg-transparent">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground rounded-full px-0 py-1">
            <span className="w-1.5 h-1.5 rounded-full bg-primary/60 shrink-0" />
            {group.label}
            <span className="text-border">·</span>
            {group.clusters.length} cards
          </span>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent size="xs" align="start" className="w-48">
              <ComingSoonItem
                label="Enviar a um espaço"
                icon={<Send className="h-4 w-4 mr-2 text-muted-foreground" />}
              />
              <ComingSoonItem
                label="Editar"
                icon={<Pencil className="h-4 w-4 mr-2 text-muted-foreground" />}
              />
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => setConfirmOpen(true)}
                className="text-destructive focus:text-destructive focus:bg-destructive/10"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Apagar disparo
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ResponsiveAlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <ResponsiveAlertDialogContent mobileClassName="px-4">
          <ResponsiveAlertDialogHeader>
            <ResponsiveAlertDialogTitle>Apagar Disparo {runNumber}?</ResponsiveAlertDialogTitle>
            <ResponsiveAlertDialogDescription>
              Esta ação vai remover permanentemente os{" "}
              <strong>{group.clusters.length} cards</strong> gerados em{" "}
              <strong>{group.label}</strong>.
            </ResponsiveAlertDialogDescription>
          </ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogFooter>
            <ResponsiveAlertDialogCancel disabled={isDeleting}>Cancelar</ResponsiveAlertDialogCancel>
            <ResponsiveAlertDialogAction
              onClick={handleDelete}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? "Apagando…" : "Sim, apagar"}
            </ResponsiveAlertDialogAction>
          </ResponsiveAlertDialogFooter>
        </ResponsiveAlertDialogContent>
      </ResponsiveAlertDialog>
    </>
  );
}

export function SyntheticUsersGrid({ clusters, isLoading, onDeleteRun, onDeletePersona, savedIds, viewMode = "grid", selectedIds, onToggleSelection, showClusters = true, showQuali = false, researches = [], showCreateNewCard = true, onCreateNew, createDisabled = false, createDisabledReason, onItemClick, itemActions = "full", canDownloadPersona = true, selectable = true, onDeleteResearch, onEditResearch, onOpenResearch, onDownloadResearch, onChangeResearchTags, onExportLlmReport, onExportResearchLlmReport }: SyntheticUsersGridProps) {
  const navigate = useNavigate();
  const { review, setReview } = useReview();
  const { accessToken } = useAuth();
  // Mesmo escopo de cliente das leituras (`use-personas`): sem ele a busca das
  // personas do grupo sai no tenant de origem do usuário MJV.
  const { customerHeaders } = useTenantScope();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewedCluster, setViewedCluster] = useState<PersonaGroup | null>(null);
  // Busca personas só sob demanda (grupo aberto no modal), nunca a lista
  // completa no carregamento da página — evita `GET /personas` na home.
  const { personas: allPersonas, loading: personasLoading } = usePersonas(viewedCluster?.id, { enabled: !!viewedCluster });
  // Grupos vêm sempre do Context compartilhado (sem fetch próprio nem prop).
  const { grupos: apiGrupos } = usePersonaGruposContext();

  const defaultCreateNew = () => navigate("/personas/briefing", { state: { startAt: "briefing" } });

  /**
   * Handler padrão ao clicar num card: abre o PersonaExplorerModal para
   * inspecionar as personas do cluster. Se o parent passar `onItemClick`,
   * delega (ex.: seleção em /quali).
   */
  const handleClusterClick = (cluster: PersonaGroup) => {
    if (onItemClick) {
      onItemClick(cluster);
      return;
    }
    setViewedCluster(cluster);
  };

  /** Eye (modo lista): abre PersonaExplorerModal com o cluster selecionado. */
  const handleViewCluster = (cluster: PersonaGroup) => {
    setViewedCluster(cluster);
  };


  const handleDownloadCluster = async (cluster: PersonaGroup) => {
    toast.info("Gerando PDF...");
    try {
      const personas = await personasApi.fetchPersonasByGroup(accessToken, cluster.id, customerHeaders);

      exportGroupPDF(cluster, personas);
    } catch {
      toast.error("Erro ao buscar personas do grupo");
    }
  };

  /** Grava nome ou tag de um grupo já criado. A lista se atualiza pelo SSE de
   *  grupos, que o api-personas publica depois do PATCH. A falha é avisada aqui e
   *  repassada, para quem editava o nome continuar editando. */
  const handleUpdateGroup = async (cluster: PersonaGroup, patch: GroupPatch) => {
    const oQue = patch.label !== undefined ? "o nome" : "a tag";
    try {
      await personasApi.atualizarGrupo(accessToken, cluster.id, patch, customerHeaders);
    } catch (err) {
      toast.error(`Não foi possível salvar ${oQue}. Tente novamente.`);
      throw err;
    }
    if (patch.label !== undefined) toast.success("Nome salvo");
    else toast.success(patch.tags?.length ? "Tag salva" : "Tag removida");
  };

  const handleChangeTags = (cluster: PersonaGroup, tags: string[]) =>
    handleUpdateGroup(cluster, { tags }).catch(() => undefined);

  const personaActions =
    itemActions === "view-only"
      ? {}
      : { onDelete: onDeleteRun, onDownload: handleDownloadCluster };

  /** Quali onView: hidrata ReviewContext com o cluster da pesquisa e abre o resultado. */
  const handleViewQuali = (research: QualiCardData) => {
    if (research.clusterId) {
      const cluster = (apiGrupos ?? []).find((c) => c.id === research.clusterId);
      if (cluster) setReview(buildReviewStateFromCluster(cluster, review));
    }
    navigate(`/quali/${research.id}/research`);
  };

  const selectedCluster = selectedId
    ? (clusters.find((c) => c.id === selectedId) ?? null)
    : null;

  const groups = useMemo(() => groupByRun(clusters), [clusters]);

  if (isLoading) return <CollectionGridSkeleton />;

  const allClusters = groups.flatMap((g) => g.clusters);
  // O catálogo de tags vive no localStorage de quem criou; as tags dos grupos
  // carregados completam as sugestões para quem edita de outra máquina.
  const knownTags = [
    ...allClusters.flatMap((c) => c.tags ?? []),
    ...(showQuali ? researches.flatMap((r) => r.tags ?? []) : []),
  ];
  // O grupo aberto no modal é lido da lista viva: nome e tag editados ali voltam
  // pelo SSE, e a cópia guardada no clique ficaria com o valor antigo.
  const liveViewedCluster = viewedCluster
    ? (allClusters.find((c) => c.id === viewedCluster.id) ?? viewedCluster)
    : null;

  return (
    <>
      {viewMode === "grid" ? (
        <CollectionGrid>
          {showCreateNewCard && (
            <CreateNewCard
              onOpen={onCreateNew ?? defaultCreateNew}
              disabled={createDisabled}
              disabledReason={createDisabledReason}
            />
          )}
          {showQuali && researches.map((research) => (
            <QualiCard
              key={research.id}
              research={research}
              isSelected={selectedIds.has(research.id)}
              onToggleSelection={selectable ? onToggleSelection : undefined}
              onDelete={onDeleteResearch}
              onEdit={() => onEditResearch?.(research.id)}
              onOpen={onOpenResearch}
              onDownload={onDownloadResearch}
              onChangeTags={onChangeResearchTags}
              knownTags={knownTags}
              onExportLlmReport={onExportResearchLlmReport}
            />
          ))}
          {showClusters && allClusters.map((cluster) => (
            <PersonaCard
              key={cluster.id}
              cluster={cluster}
              personas={allPersonas ?? undefined}
              isSelected={selectedIds.has(cluster.id)}
              onClick={handleClusterClick}
              onToggleSelection={onToggleSelection}
              selectable={selectable}
              {...personaActions}
              onChangeTags={itemActions === "view-only" ? undefined : handleChangeTags}
              onExportLlmReport={onExportLlmReport}
              knownTags={knownTags}
            />
          ))}
        </CollectionGrid>
      ) : (
        <div className="flex flex-col rounded-lg border border-border overflow-hidden">
          {showQuali && researches.map((research, idx) => (
            <QualiListItem
              key={research.id}
              research={research}
              isFirst={idx === 0}
              isSelected={selectedIds.has(research.id)}
              onToggleSelection={selectable ? onToggleSelection : undefined}
              onView={onOpenResearch ? undefined : handleViewQuali}
              onOpen={onOpenResearch}
              onEdit={() => onEditResearch?.(research.id)}
              onDelete={onDeleteResearch}
              onDownload={onDownloadResearch}
              onChangeTags={onChangeResearchTags}
              knownTags={knownTags}
            />
          ))}
          {showClusters && allClusters.map((cluster, idx) => {
            const isFirstOverall = idx === 0 && !(showQuali && researches.length > 0);
            return (
              <PersonaListItem
                key={cluster.id}
                cluster={cluster}
                personas={allPersonas ?? undefined}
                isSelected={selectedIds.has(cluster.id)}
                isFirst={isFirstOverall}
                onToggleSelection={onToggleSelection}
                onView={handleViewCluster}
                selectable={selectable}
                {...personaActions}
                onChangeTags={itemActions === "view-only" ? undefined : handleChangeTags}
                knownTags={knownTags}
              />
            );
          })}
        </div>
      )}

      {/* ── Cluster detail modal ── */}
      <ResponsiveDialog
        open={!!selectedCluster}
        onOpenChange={(open) => !open && setSelectedId(null)}
      >
        <ResponsiveDialogContent
          className="max-w-[860px] w-full p-6 max-h-[90vh] overflow-y-auto"
          mobileClassName="px-4 max-h-[90vh] overflow-y-auto"
        >
          <ResponsiveDialogTitle>
            {selectedCluster?.label ?? "Detalhes"}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {selectedCluster?.description}
          </ResponsiveDialogDescription>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      {/* ── Personas explorer (Eye) ── */}
      <PersonaExplorerModal
        open={!!viewedCluster}
        onOpenChange={(open) => !open && setViewedCluster(null)}
        cluster={liveViewedCluster}
        onUpdateGroup={
          liveViewedCluster && itemActions !== "view-only"
            ? (patch) => handleUpdateGroup(liveViewedCluster, patch)
            : undefined
        }
        // As mesmas ações do menu do card. Excluir fecha o modal antes de quem
        // chama confirmar: o grupo apagado não pode ficar aberto atrás da confirmação.
        onDeleteGroup={
          liveViewedCluster && itemActions !== "view-only"
            ? () => {
                setViewedCluster(null);
                onDeleteRun(liveViewedCluster);
              }
            : undefined
        }
        onDownloadGroup={
          liveViewedCluster && itemActions !== "view-only"
            ? () => void handleDownloadCluster(liveViewedCluster)
            : undefined
        }
        // `allPersonas === null` cobre o frame inicial em que o fetch ainda não
        // marcou loading (evita flash de "sem personas"); vira `[]` (não-null)
        // quando um grupo vazio resolve, aí sim liberando o estado vazio.
        loading={!!viewedCluster && (personasLoading || allPersonas === null)}
        users={
          viewedCluster
            ? (() => {
                const base = allPersonas ?? [];
                const byClusterId = base.filter((u) => u.clusterId === viewedCluster.id);
                if (byClusterId.length > 0) return byClusterId;
                const ids = new Set(viewedCluster.persona_ids ?? []);
                return ids.size > 0 ? base.filter((u) => ids.has(u.id)) : base;
              })()
            : undefined
        }
        onDeletePersona={onDeletePersona}
        canDownload={canDownloadPersona}
      />
    </>
  );
}
