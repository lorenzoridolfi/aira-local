import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { AnimatePresence, motion } from "motion/react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@/components/shared/responsive-modal";
import { Input } from "@aira/ui/components/input";
import { Textarea } from "@aira/ui/components/textarea";
import { Heading } from "@aira/ui/components/heading";
import { Button } from "@aira/ui/components/button";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { useIsMobile } from "@aira/ui/components/use-mobile";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import {
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  Plus,
  FileStack,
  UploadCloud,
  Info,
} from "lucide-react";
import { WORKSPACE_ICONS, WORKSPACE_ICON_NAMES } from "./workspace-icons";
import { MjvLogo } from "./SpaceCardMjv";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { randomToken, randomUnitFloat } from "@/lib/random";
import { useMutation } from "@/hooks/use-mutation";
import { COPY } from "@/lib/ui/copy";
import { useIsMJV, useIsMjvAdmin } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import { Wifi, Box as BoxIcon } from "lucide-react";
import type { CreateWorkspaceInput, Workspace, Artifact, WorkspaceKind } from "../types";
import { ArtifactPicker } from "./ArtifactPicker";
import { SourceItem, type SourceType } from "./SourceItem";

/* ── Constants ── */

const ICON_COLORS = [
  "#6366f1", "#8b5cf6", "#a855f7", "#d946ef",
  "#ec4899", "#f43f5e", "#ef4444", "#f97316",
  "#eab308", "#84cc16", "#22c55e", "#14b8a6",
  "#06b6d4", "#3b82f6", "#6474a4", "#78716c",
];

function randomFrom<T>(arr: T[]): T {
  return arr[Math.floor(randomUnitFloat() * arr.length)];
}

/* ── Helpers ── */

interface UploadedSource {
  id: string;
  title: string;
  type: SourceType;
  size: string;
  isActive: boolean;
}

function extToSourceType(name: string): SourceType {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "pdf": return "pdf";
    case "doc": case "docx": return "doc";
    case "xls": case "xlsx": case "csv": return "excel";
    case "png": case "jpg": case "jpeg": case "svg": case "gif": case "webp": return "image";
    case "md": return "md";
    default: return "file";
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function artifactToSourceType(type: string): SourceType {
  switch (type) {
    case "persona": return "doc";
    case "interview": return "doc";
    default: return "file";
  }
}

/** Realce do container enquanto há arquivo sendo arrastado por cima. */
const DRAG_RING_CLASS = "ring-2 ring-primary ring-inset border-primary/50";

const KIND_OPTIONS: { id: WorkspaceKind; label: string; icon: React.ReactNode }[] = [
  { id: "mjv-variant", label: "Entrega de projetos", icon: <MjvLogo className="h-3.5 w-auto shrink-0" /> },
  { id: "mjv-trend", label: "Flint Insight", icon: <Wifi className="size-4 shrink-0" /> },
  { id: "standard", label: "Espaço Padrão", icon: <BoxIcon className="size-4 shrink-0" /> },
];

/**
 * mjv-admin sempre escolhe o tipo (inclusive em espaço interno, sem cliente —
 * modelo B); mjv-member só dentro de um cliente.
 */
function canPickWorkspaceKind(
  isMjvAdmin: boolean,
  isMJV: boolean,
  currentTenantId: string | null,
): boolean {
  return isMjvAdmin || (isMJV && currentTenantId !== null);
}

/**
 * Internos (sem cliente) nascem "Espaço Padrão"; só dentro de um cliente o
 * default é "Entrega de projetos". Customer (sem picker) sempre "standard".
 */
function resolveDefaultKind(canPickKind: boolean, currentTenantId: string | null): WorkspaceKind {
  return canPickKind && currentTenantId !== null ? "mjv-variant" : "standard";
}

function dialogTitle(step: number, isEditMode: boolean): string {
  if (step !== 1) return "Fontes do espaço";
  return isEditMode ? "Configurações do espaço" : "Criar espaço";
}

function dialogDescription(step: number, isEditMode: boolean, selectedCount: number): string {
  if (step !== 1) {
    const plural = selectedCount !== 1 ? "s" : "";
    return `${selectedCount} artefato${plural} selecionado${plural}.`;
  }
  return isEditMode ? "Edite o espaço" : "Crie um espaço de trabalho";
}

/* ── Props ── */

interface CreateWorkspaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: CreateWorkspaceInput) => Promise<Workspace>;
  /** If provided, modal works in edit mode */
  workspace?: Workspace | null;
  /** Artifacts already attached to the workspace (edit mode) */
  artifacts?: Artifact[];
  onUpdate?: (input: Partial<CreateWorkspaceInput>) => Promise<void>;
  initialName?: string;
}

export function CreateWorkspaceModal({
  open,
  onOpenChange,
  onCreate,
  workspace,
  artifacts: existingArtifacts = [],
  onUpdate,
  initialName = "",
}: CreateWorkspaceModalProps) {
  const navigate = useNavigate();
  const isEditMode = !!workspace;
  // Drag-drop só em desktop até DS suportar touch sensor (commit 7705a6d).
  const isMobile = useIsMobile();

  const [step, setStep] = useState(1);

  // Step 1 state
  const [name, setName] = useState("");
  const [customInstructions, setCustomInstructions] = useState("");
  const [isInstructionsOpen, setIsInstructionsOpen] = useState(false);
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);
  const [selectedIcon, setSelectedIcon] = useState("Box");
  const [selectedColor, setSelectedColor] = useState("#6366f1");

  // Step 2 state
  const [selectedArtifacts, setSelectedArtifacts] = useState<string[]>([]);
  const [uploadedSources, setUploadedSources] = useState<UploadedSource[]>([]);
  const [isUpdating, setIsUpdating] = useState(false);

  // Kind picker: regras em canPickWorkspaceKind/resolveDefaultKind.
  const isMJV = useIsMJV();
  const isMjvAdmin = useIsMjvAdmin();
  const { currentTenantId } = useTenant();
  const canPickKind = canPickWorkspaceKind(isMjvAdmin, isMJV, currentTenantId);
  const defaultKind = resolveDefaultKind(canPickKind, currentTenantId);
  const [kind, setKind] = useState<WorkspaceKind>(defaultKind);

  // Drag & drop
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Pre-fill in edit mode or sync initialName
  useEffect(() => {
    if (!open) return;
    if (isEditMode && workspace) {
      setName(workspace.name);
      setKind(workspace.kind ?? "standard");
      setCustomInstructions(workspace.custom_instructions ?? "");
      setSelectedIcon(workspace.icon ?? "Box");
      setSelectedColor(workspace.color ?? "#6366f1");
      setSelectedArtifacts(workspace.artifact_ids ?? []);
      if (workspace.custom_instructions) setIsInstructionsOpen(true);
    } else {
      setKind(defaultKind);
      if (initialName) setName(initialName);
    }
  }, [open, isEditMode, workspace, initialName, defaultKind]);

  const resetForm = () => {
    setName("");
    setKind(defaultKind);
    setCustomInstructions("");
    setSelectedIcon("Box");
    setSelectedColor("#6366f1");
    setIsIconPickerOpen(false);
    setIsInstructionsOpen(false);
    setStep(1);
    setSelectedArtifacts([]);
    setUploadedSources([]);
    setIsUpdating(false);
    onOpenChange(false);
  };

  const create = useMutation({
    mutationFn: onCreate,
    successMessage: (ws) => COPY.success.created(`Espaço "${ws.name}"`),
    errorMessage: "Não foi possível criar o espaço. Tente novamente.",
    onSuccess: (ws) => {
      resetForm();
      // openKnowledgePanel: WorkspaceView abre o painel de KB já ao montar,
      // pra usuário adicionar fontes logo após criar (substitui o antigo step 2).
      navigate(`/workspaces/${ws.id}`, { state: { openKnowledgePanel: true } });
    },
  });

  const handleCreate = () => {
    const finalIcon = isIconPickerOpen ? selectedIcon : randomFrom(WORKSPACE_ICON_NAMES);
    const finalColor = isIconPickerOpen ? selectedColor : randomFrom(ICON_COLORS);

    void create.mutate({
      name: name.trim() || "Sem título",
      kind,
      custom_instructions: customInstructions.trim() || undefined,
      icon: finalIcon,
      color: finalColor,
      artifact_ids: selectedArtifacts,
    });
  };

  const handleUpdate = async () => {
    if (isUpdating || !onUpdate) return;
    setIsUpdating(true);
    try {
      await onUpdate({
        name: name.trim() || "Sem título",
        custom_instructions: customInstructions.trim() || undefined,
        icon: selectedIcon,
        color: selectedColor,
        artifact_ids: selectedArtifacts,
      });
      toast.success(COPY.success.updated("Espaço"));
      resetForm();
    } catch {
      toast.error(COPY.errors.save);
    } finally {
      setIsUpdating(false);
    }
  };

  const isBusy = create.isPending || isUpdating;

  const toggleArtifact = (id: string) => {
    setSelectedArtifacts((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  /* ── Drag & Drop ── */

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) setIsDragging(false);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleFileSelect = (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    const newSources: UploadedSource[] = fileArray.map((file) => ({
      id: `upload-${Date.now()}-${randomToken(7)}`,
      title: file.name,
      type: extToSourceType(file.name),
      size: formatFileSize(file.size),
      isActive: true,
    }));
    setUploadedSources((prev) => [...prev, ...newSources]);

    toast.success("Fontes adicionadas", {
      description: `${fileArray.length} ${fileArray.length === 1 ? "arquivo adicionado" : "arquivos adicionados"}.`,
      icon: <UploadCloud className="size-4" />,
    });

    if (fileInputRef.current) fileInputRef.current.value = "";
    // Ensure we're on step 2 when files are dropped
    if (step === 1) setStep(2);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounterRef.current = 0;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelect(e.dataTransfer.files);
    }
  };

  const removeUploadedSource = (id: string) => {
    setUploadedSources((prev) => prev.filter((s) => s.id !== id));
  };

  // Drag-drop só em desktop até DS suportar touch sensor (commit 7705a6d):
  // em mobile o container simplesmente não recebe os handlers.
  const dragHandlers = isMobile
    ? {}
    : {
        onDragEnter: handleDragEnter,
        onDragLeave: handleDragLeave,
        onDragOver: handleDragOver,
        onDrop: handleDrop,
      };
  const dragRingClass = isDragging ? DRAG_RING_CLASS : undefined;

  const selectedCount = selectedArtifacts.length;

  /* ── Renders por passo ──
   * Funções (e não subcomponentes) de propósito: chamadas em `{renderStepX()}`
   * a árvore resultante é idêntica à do JSX inline, então nada remonta nem
   * perde foco entre renders. */

  const renderStep1 = () => (
    <div className="flex flex-col gap-6 mt-2 animate-in fade-in slide-in-from-left-4 duration-300">
      {canPickKind && (
        <div className="flex flex-col gap-1.5">
          <Label className="font-normal text-secondary-foreground">Tipo de espaço</Label>
          <div className="grid grid-cols-3 gap-2">
            {KIND_OPTIONS.map((opt) => {
              const selected = kind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-md border p-3 text-xs transition-colors",
                    selected
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-border bg-popover text-muted-foreground hover:bg-muted/40",
                  )}
                >
                  {opt.icon}
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="space-name" className="font-normal text-secondary-foreground">Nome do espaço</Label>
        <Input
          id="space-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex: Análise de Mercado Q2"
          className="w-full"
          maxLength={50}
          autoFocus
        />
      </div>

      {/* Contexto — visível para todos os kinds. Variantes MJV ganham
          tooltip ao lado deixando claro que o conteúdo não é exposto
          ao cliente; standard mantém o "(opcional)" inline. */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsInstructionsOpen(!isInstructionsOpen)}
            className="flex items-center gap-2 text-sm font-normal text-secondary-foreground hover:text-primary transition-colors text-left outline-none group"
          >
            {isInstructionsOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground group-hover:text-primary" /> : <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary" />}
            Contexto
            {kind === "standard" && (
              <span className="text-muted-foreground font-normal">(opcional)</span>
            )}
          </button>
          {kind !== "standard" && (
            <Tooltip>
              <TooltipTrigger asChild>
                {/* Gatilho de tooltip de verdade: precisa ser focável, então é
                    um <button> nativo (e não um <span tabIndex={0}>, que seria
                    um tab stop sem papel). `type="button"` impede submit. */}
                <button
                  type="button"
                  aria-label="Sobre o campo Contexto"
                  className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground cursor-help outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  <Info className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[220px] text-xs">
                Campo opcional e não visível ao cliente.
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        {isInstructionsOpen && (
          <Textarea
            id="space-instructions"
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder="Oriente como a Flint deve atuar especificamente neste espaço."
            className="w-full min-h-[80px] resize-none animate-in fade-in slide-in-from-top-1 duration-200"
          />
        )}
      </div>

      {/* Ícone & cor — só para kind=standard. Variantes MJV usam ícone fixo. */}
      {kind === "standard" && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => setIsIconPickerOpen(!isIconPickerOpen)}
              className="flex items-center gap-2 text-sm font-normal text-secondary-foreground hover:text-primary transition-colors text-left w-full outline-none group"
            >
              {isIconPickerOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground group-hover:text-primary" /> : <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary" />}
              Ícone e cor
            </button>

            {isIconPickerOpen && (
              <div className="flex flex-col gap-1.5 animate-in fade-in slide-in-from-top-1 duration-200">
                <ScrollArea className="h-[160px] rounded-md border border-border p-2">
                  <div className="grid grid-cols-8 gap-1">
                    {WORKSPACE_ICON_NAMES.map((iconName) => {
                      const Icon = WORKSPACE_ICONS[iconName];
                      if (!Icon) return null;
                      return (
                        <button
                          key={iconName}
                          type="button"
                          onClick={() => setSelectedIcon(iconName)}
                          className={cn(
                            "flex items-center justify-center size-10 rounded-md transition-colors",
                            selectedIcon === iconName
                              ? "bg-primary/15 text-primary ring-1 ring-primary/40"
                              : "text-muted-foreground hover:bg-accent/20 hover:text-foreground"
                          )}
                          title={iconName}
                        >
                          <Icon className="size-5 fill-none" strokeWidth={1.5} style={{ color: `${selectedColor}80` }} />
                        </button>
                      );
                    })}
                  </div>
                </ScrollArea>

                <div className="flex items-center justify-between pt-1">
                  {ICON_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setSelectedColor(hex)}
                      className={cn(
                        "size-6 rounded-full transition-all shrink-0",
                        selectedColor === hex ? "ring-2 ring-offset-2 ring-offset-card" : "hover:scale-110"
                      )}
                      style={{ backgroundColor: hex, "--tw-ring-color": hex } as React.CSSProperties}
                    />
                  ))}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Actions Step 1 — em create mode salva direto; gestão de fontes
          acontece no painel de KB do SpaceView. Edit mode mantém step 2
          pra gerenciar artefatos já vinculados. */}
      <div className="flex justify-end pt-4">
        {isEditMode ? (
          <Button type="button" onClick={() => setStep(2)} className="gap-2">
            Próximo
            <ChevronRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            type="button"
            onClick={handleCreate}
            disabled={isBusy}
            isLoading={isBusy}
          >
            Criar espaço
          </Button>
        )}
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className="flex flex-col gap-5 mt-4 animate-in fade-in slide-in-from-right-4 duration-300">
      {/* ── Artifact picker (quali) ── */}
      <ScrollArea className="h-[200px] rounded-md border border-border p-3">
        <ArtifactPicker selectedIds={selectedArtifacts} onToggle={toggleArtifact} />
      </ScrollArea>

      {/* ── RAG files section ── */}
      <div>
        <h4 className="text-xs font-semibold text-muted-foreground tracking-wider mb-2 px-1">
          Arquivos do espaço
        </h4>

        {(existingArtifacts.length > 0 || uploadedSources.length > 0) && (
          <ScrollArea className="h-[160px] rounded-md border border-border bg-background/50 mb-2">
            <div className="py-1">
              <AnimatePresence initial={false}>
                {/* Existing artifacts from workspace */}
                {existingArtifacts.map((artifact) => (
                  <SourceItem
                    key={artifact.id}
                    id={artifact.id}
                    title={artifact.name}
                    type={artifactToSourceType(artifact.type)}
                    size={artifact.summary}
                  />
                ))}

                {/* Uploaded files */}
                {uploadedSources.map((source) => (
                  <motion.div
                    key={source.id}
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
                      onRemove={removeUploadedSource}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </ScrollArea>
        )}

        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          multiple
          aria-label="Adicionar fontes ao espaço"
          onChange={(e) => e.target.files && handleFileSelect(e.target.files)}
        />

        <Button
          variant="outline"
          size="sm"
          className="w-full gap-2 border-dashed border-primary/30 text-primary hover:bg-primary/5 hover:border-primary"
          onClick={() => fileInputRef.current?.click()}
        >
          <Plus className="w-3.5 h-3.5" />
          Adicionar ou arrastar arquivo
        </Button>
      </div>

      {/* Actions Step 2 */}
      <div className="flex justify-between items-center pt-4 border-t border-transparent">
        <Button
          type="button"
          variant="ghost"
          onClick={() => setStep(1)}
          className="gap-2 text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          Voltar
        </Button>
        <Button
          type="button"
          onClick={isEditMode ? handleUpdate : handleCreate}
          disabled={isBusy}
          isLoading={isBusy}
        >
          {isEditMode ? "Salvar" : "Criar espaço"}
        </Button>
      </div>
    </div>
  );

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(val) => {
        if (isBusy) {
          return;
        }
        if (!val) {
          resetForm();
        }
      }}
    >
      <ResponsiveDialogContent
        className={cn(
          "max-w-[600px] bg-popover border-border transition-all duration-300",
          dragRingClass
        )}
        mobileClassName={cn(
          "px-4 bg-popover transition-all duration-300",
          dragRingClass
        )}
        {...dragHandlers}
      >
        {/* Drop overlay */}
        <AnimatePresence>
          {isDragging && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-50 rounded-[inherit] bg-background/80 backdrop-blur-sm border-2 border-dashed border-primary flex flex-col items-center justify-center pointer-events-none overflow-hidden"
            >
              <FileStack className="h-10 w-10 text-primary mb-4 animate-bounce" />
              <Heading variant="h5" as="h3">Solte arquivos aqui</Heading>
              <p className="text-sm text-muted-foreground mt-1">Eles serão adicionados a este espaço</p>
            </motion.div>
          )}
        </AnimatePresence>

        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className="text-lg font-semibold">
            {dialogTitle(step, isEditMode)}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="sr-only">
            {dialogDescription(step, isEditMode, selectedCount)}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {step === 1 ? renderStep1() : renderStep2()}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
