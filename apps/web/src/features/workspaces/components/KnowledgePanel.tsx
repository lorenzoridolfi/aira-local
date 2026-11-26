import { useState, useCallback } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import {
  X,
  Plus,
  FileStack,
  UploadCloud,
  Loader2,
  Paperclip,
  Shapes,
} from "lucide-react";
import type { IndexingStatus } from "../hooks/use-knowledge-uploads";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Heading } from "@aira/ui/components/heading";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import type { Artifact } from "../types";
import { ArtifactPickerDialog } from "./ArtifactPickerDialog";
import { ArtifactViewerModal, type ArtifactViewerSource } from "./ArtifactViewerModal";
import { SourceItem } from "./SourceItem";
import { SourceProjectGroup, type LockedSource } from "./SourceProjectGroup";
import { CapacityBar } from "./CapacityBar";
import { UploadRowsList } from "./UploadRowsList";
import { artifactToSourceType } from "./knowledge-panel-helpers";
import {
  useKnowledgeUploads,
  type UploadedSource,
} from "../hooks/use-knowledge-uploads";
import { DeleteDocumentDialog } from "./DeleteDocumentDialog";
import { workspaceApiService } from "../services/workspace-api-service";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";

/* ── Props ── */

interface KnowledgePanelProps {
  onClose: () => void;
  workspaceId: string;
  artifacts: Artifact[];
  allArtifactIds: string[];
  onAttach: (id: string) => Promise<void>;
  onDetach: (id: string) => Promise<void>;
  /** Fontes pré-populadas (demo). Re-semeia quando a identidade do array muda. */
  initialUploadedSources?: UploadedSource[];
  /** Indica conexão WebSocket ativa para atualizações em tempo real. */
  isRealTime?: boolean;
  /**
   * Upload, exclusão ou reprocessamento mudaram os documentos no backend: o dono
   * da lista (`useWorkspace.refresh`) recarrega, e a re-semeadura traz a lista
   * real — com o status de indexação, que o SSE/polling passa a acompanhar.
   */
  onDocumentsChanged?: () => void;
  /**
   * Grupo de anexos do projeto (Spaces MJV/AiraInsight). Renderiza no topo
   * da lista como accordion. Por padrão é read-only (modo tenant); quando
   * `editable` é true (mjv-admin), itens podem ser adicionados/removidos e
   * a lista flat de extras some — todo upload alimenta o grupo do projeto.
   */
  lockedGroup?: {
    title: string;
    items: LockedSource[];
    editable?: boolean;
    onAddItem?: (source: UploadedSource) => void;
    onRemoveItem?: (id: string) => void;
  };
}

export function KnowledgePanel({
  onClose,
  workspaceId,
  artifacts,
  allArtifactIds,
  onAttach,
  onDetach,
  initialUploadedSources,
  lockedGroup,
  isRealTime,
  onDocumentsChanged,
}: KnowledgePanelProps) {
  const { accessToken } = useAuth();
  // MTFG-05: o escopo vem do HOOK, não de prop — mesma decisão do
  // `useIndexingPolling`. O painel já lê o token direto do `useAuth`; puxar o
  // cliente pela mesma via mantém uma fonte de verdade só e evita que um
  // consumidor novo (hoje só o `WorkspaceView`) esqueça de repassar a prop e
  // volte a excluir documento no tenant de origem do token.
  const { customerHeaders } = useTenantScope();
  const isProjectEditable = Boolean(lockedGroup?.editable);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [viewer, setViewer] = useState<{
    source: ArtifactViewerSource;
    onDelete?: () => void;
  } | null>(null);
  const {
    isDragging,
    isUploading,
    uploadRows,
    uploadedSources,
    setUploadedSources,
    fileInputRef,
    handleFileSelect,
    retryUpload,
    dismissUpload,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  } = useKnowledgeUploads({
    workspaceId,
    initialUploadedSources,
    onUploadComplete: isProjectEditable ? lockedGroup?.onAddItem : undefined,
    customerHeaders,
    onDocumentsChanged,
  });

  const openPicker = () => {
    setPendingIds(allArtifactIds);
    setPickerOpen(true);
  };

  const handleSave = async () => {
    const toDetach = allArtifactIds.filter((id) => !pendingIds.includes(id));
    const toAttach = pendingIds.filter((id) => !allArtifactIds.includes(id));
    for (const id of toDetach) await onDetach(id);
    for (const id of toAttach) await onAttach(id);
    setPickerOpen(false);
  };

  const handleDeleteDocument = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await workspaceApiService.deleteDocument(
        accessToken,
        workspaceId,
        deleteTarget.id,
        customerHeaders,
      );
      setUploadedSources((prev) => prev.filter((s) => s.id !== deleteTarget.id));
      onDocumentsChanged?.();
      toast.success("Documento excluído com sucesso");
    } catch {
      toast.error("Erro ao excluir documento. Tente novamente.");
      throw new Error();
    }
  }, [deleteTarget, accessToken, customerHeaders, workspaceId, setUploadedSources, onDocumentsChanged]);

  const handleRetryIndexing = useCallback(async (id: string | number) => {
    try {
      await workspaceApiService.retryIndexing(
        accessToken,
        workspaceId,
        String(id),
        customerHeaders,
      );
      setUploadedSources((prev) =>
        prev.map((s) =>
          s.id === String(id) ? { ...s, indexingStatus: "PENDING" as IndexingStatus } : s
        )
      );
      onDocumentsChanged?.();
      toast.success("Reprocessamento solicitado");
    } catch {
      toast.error("Erro ao solicitar reprocessamento");
    }
  }, [accessToken, customerHeaders, workspaceId, setUploadedSources, onDocumentsChanged]);

  // Extraído do JSX para não aninhar funções além de 4 níveis (S2004): dentro do
  // `map` o `onClick` já era o 3º nível, o `onDelete` o 4º e o `catch` o 5º.
  // Mesmo motivo do `openArtifactViewer` abaixo: dentro do `map` o `onClick` já
  // era o 3º nível e o `onDelete` o 4º — depois da extração do corpo do JSX isso
  // passou de 4 e acendeu typescript:S2004. Içar o handler devolve a contagem.
  const openSourceViewer = useCallback(
    (source: (typeof uploadedSources)[number]) => {
      setViewer({
        source: {
          id: source.id,
          title: source.title,
          type: source.type,
          size: source.size,
          signedUrl: source.signedUrl,
        },
        onDelete: () => {
          setViewer(null);
          setDeleteTarget({ id: source.id, name: source.title });
        },
      });
    },
    [],
  );

  const openArtifactViewer = useCallback(
    (artifact: Artifact) => {
      setViewer({
        source: {
          id: artifact.id,
          title: artifact.name,
          type: artifactToSourceType(artifact.type),
          size: artifact.summary,
        },
        // `onDelete` é `() => void`; `onDetach` devolve Promise. O `void`
        // descarta explicitamente, e o catch evita unhandled rejection.
        onDelete: () => {
          void onDetach(artifact.id).catch(() => {});
        },
      });
    },
    [onDetach]
  );

  const renderListaFlat = () => {
    if (!isProjectEditable && (artifacts.length > 0 || uploadedSources.length > 0)) {
      return (
        <div className="space-y-0">
          <AnimatePresence initial={false}>
            {artifacts.map((artifact) => (
              <SourceItem
                key={artifact.id}
                id={artifact.id}
                title={artifact.name}
                type={artifactToSourceType(artifact.type)}
                size={artifact.summary}
                onClick={() => openArtifactViewer(artifact)}
                onRemove={(id) => onDetach(String(id))}
              />
            ))}
            {uploadedSources.map((source) => (
              <motion.div
                key={source.id}
                className="w-full min-w-0"
                initial={{ opacity: 0, height: 0, scale: 0.95 }}
                animate={{ opacity: 1, height: "auto", scale: 1 }}
                exit={{ opacity: 0, height: 0, scale: 0.9 }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              >
                <SourceItem
                  id={source.id}
                  title={source.title}
                  type={source.type}
                  size={source.size}
                  indexingStatus={source.indexingStatus}
                  indexError={source.indexError}
                  onRetryIndexing={handleRetryIndexing}
                  onClick={() => openSourceViewer(source)}
                  onRemove={() => {
                    setDeleteTarget({ id: source.id, name: source.title });
                  }}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      );
    }
    if (!lockedGroup && !isProjectEditable) {
      return (
        <div className="flex flex-col items-center justify-center py-16 px-6">
          <FileStack className="h-12 w-12 text-muted-foreground/40 mb-4" />
          <p className="text-sm text-foreground text-center mb-1">
            Nenhuma fonte adicionada
          </p>
          <p className="text-xs text-muted-foreground text-center">
            Arraste arquivos ou clique no botão abaixo para começar
          </p>
        </div>
      );
    }
    return null;
  };

  return (
    <>
      <motion.aside
        key="knowledge-panel"
        initial={{ width: 0, opacity: 0 }}
        animate={{ width: 400, opacity: 1 }}
        exit={{ width: 0, opacity: 0 }}
        transition={{
          type: "spring",
          damping: 28,
          stiffness: 220,
          mass: 0.8,
        }}
        className="shrink-0 bg-card border border-border rounded-2xl overflow-hidden mr-4 mb-6 relative"
        style={{ height: "calc(100% - 24px)" }}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <div className="h-full w-[400px] flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-6 pt-4 pb-3 border-b border-border shrink-0">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Heading variant="h6" as="h4">Base de conhecimento</Heading>
                {isRealTime && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 text-[10px] font-medium">
                    {/* Sem espaço entre o dot e o texto: o respiro vem do
                        `gap-1` do inline-flex. */}
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />Tempo real
                  </span>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Capacity bar */}
            <CapacityBar
              totalSources={
                artifacts.length +
                uploadedSources.length +
                (lockedGroup?.items.length ?? 0)
              }
            />
          </div>

          {/* Source list */}
          <ScrollArea className="flex-1 w-full [&>[data-radix-scroll-area-viewport]>div]:!block [&>[data-radix-scroll-area-viewport]>div]:!w-full">
            <div className="py-4 w-full min-w-0">
              {/* Per-file upload rows */}
              <UploadRowsList
                rows={uploadRows}
                onRetry={retryUpload}
                onDismiss={dismissUpload}
              />

              {/* Project group (Spaces MJV/AiraInsight). Sempre visível em modo
                  editable (mesmo vazio); em modo read-only só com itens. */}
              {lockedGroup && (lockedGroup.items.length > 0 || isProjectEditable) && (
                <SourceProjectGroup
                  title={lockedGroup.title}
                  items={lockedGroup.items}
                  editable={isProjectEditable}
                  onRemoveItem={lockedGroup.onRemoveItem}
                  onOpenArtifact={(item) =>
                    setViewer({
                      source: {
                        id: item.id,
                        title: item.title,
                        type: item.type,
                        size: item.size,
                      },
                      onDelete: isProjectEditable && lockedGroup.onRemoveItem
                        ? () => lockedGroup.onRemoveItem!(item.id)
                        : undefined,
                    })
                  }
                />
              )}

              {/* Lista flat de extras — escondida em modo editable (mjv-admin
                  usa só o grupo do projeto). */}
              {renderListaFlat()}
            </div>
          </ScrollArea>

          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept=".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg"
            aria-label="Adicionar fonte ao espaço"
            onChange={(e) => e.target.files && handleFileSelect(e.target.files)}
          />

          {/* Add button */}
          <div className="px-6 py-4 border-t border-border shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  disabled={isUploading}
                  className="w-full justify-center gap-2 border-2 border-dashed border-primary/30 bg-transparent text-primary hover:bg-primary/5 hover:border-primary disabled:opacity-60"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Enviando...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>{isProjectEditable ? "Adicionar fonte do projeto" : "Adicionar Fonte"}</span>
                    </>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent size="xs" align="center" className="w-[240px]">
                <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                  <Paperclip className="size-4" />
                  Anexar arquivo
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={openPicker}>
                  <Shapes className="size-4" />
                  Itens Criados
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Drop overlay */}
        {isDragging && (
          <div className="absolute inset-0 bg-primary/5 border-2 border-dashed border-primary rounded-2xl z-50 flex flex-col items-center justify-center pointer-events-none">
            <UploadCloud className="h-16 w-16 text-primary mb-4" />
            <p className="text-lg text-primary font-medium">Solte para adicionar às fontes</p>
          </div>
        )}
      </motion.aside>

      {/* Picker dialog */}
      <ArtifactPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        pendingIds={pendingIds}
        onToggle={(id) =>
          setPendingIds((prev) =>
            prev.includes(id)
              ? prev.filter((a) => a !== id)
              : [...prev, id]
          )
        }
        onSave={handleSave}
      />

      {/* Artifact viewer modal */}
      <ArtifactViewerModal
        open={viewer !== null}
        onOpenChange={(open) => {
          if (!open) setViewer(null);
        }}
        source={viewer?.source ?? null}
        canDelete={Boolean(viewer?.onDelete)}
        onDelete={viewer?.onDelete}
      />

      {/* Delete confirmation dialog */}
      <DeleteDocumentDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        onConfirm={handleDeleteDocument}
        documentName={deleteTarget?.name ?? ""}
      />
    </>
  );
}
