/**
 * KnowledgeExplorer — conteúdo da seção Biblioteca do AI Squads
 * (/canvas/squads/knowledge).
 *
 * Terceiro pilar da demo (squads · personas · conhecimento): documentos que
 * podem ser vinculados a agentes e anexados como base de tasks. Master-detail
 * como Squads/Perfis: árvore de pastas à esquerda (hierárquica — subpastas via
 * parentId, multi-open); à direita o grid — ou o detalhe do doc selecionado
 * (KnowledgeDocPanel), inline, sem modal.
 *
 * Gestão completa no mock: criar/renomear/mover/apagar pastas e docs (⋮ e
 * clique direito — ContextMenu do DS via ArtifactTree), arrastar doc pra pasta
 * (DnD da árvore e dos cards), Baixar, busca que filtra árvore + grid e
 * ordenação do grid. Busca, upload e ordenação vivem no HEADER do LibraryView:
 * query/sort chegam por prop e o botão de upload dispara o input daqui via
 * ref. Estado mock em memória; ver spec 2026-07-20-knowledge-library-design.md.
 */

import { useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Check,
  Download,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Pencil,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@aira/ui/components/context-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { ArtifactTree, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { cn } from "@aira/ui/lib/utils";
import { useConfirm } from "@/hooks/use-confirm";
import { useFileDropZone } from "@/features/workspaces/components/attachments/use-file-drop-zone";
import { MOCK_KNOWLEDGE_DOCS } from "@/mocks/knowledge-mock-data"; // @mock
import {
  KNOWLEDGE_FOLDER_SEED,
  KNOWLEDGE_SORTS,
  childFolders,
  folderSubtreeIds,
  matchesKnowledgeSearch,
  moveFolderTargets,
  sortKnowledgeDocs,
  type KnowledgeDoc,
  type KnowledgeFolder,
  type KnowledgeSort,
} from "./knowledge-nav";
import { KnowledgeDocCard, KNOWLEDGE_TYPE_ICONS } from "./KnowledgeDocCard";
import { KnowledgeDocPanel } from "./KnowledgeDocPanel";
import { docFromFile, downloadDoc } from "./knowledge-upload";

const UPLOAD_ACCEPT = ".pdf,.docx,.xlsx,.md,.txt";

// Ids da árvore (padrão path-like do squad-tree): kf:<pasta>/doc:<id>.
const KFOLDER = (folderId: string) => `kf:${folderId}`;
const KDOC = (folderId: string, docId: string) => `${KFOLDER(folderId)}/doc:${docId}`;

/** Valor-sentinela da raiz nos Selects de destino (Radix não aceita ""). */
const ROOT = "__root__";

/** Ícone de pasta que reflete o estado aberto (mesmo idiom dos explorers). */
function folderIcon(open: boolean) {
  const Icon = open ? FolderOpen : Folder;
  return <Icon className="size-3 shrink-0 text-muted-foreground" />;
}

/** Pastas em ordem de árvore (DFS) com a profundidade — alimenta os Selects
    de destino com indentação. */
function flattenFolders(
  folders: KnowledgeFolder[],
  parentId: string | null = null,
  depth = 0,
): Array<{ folder: KnowledgeFolder; depth: number }> {
  return childFolders(folders, parentId).flatMap((folder) => [
    { folder, depth },
    ...flattenFolders(folders, folder.id, depth + 1),
  ]);
}

/**
 * Árvore: pastas aninhadas (parentId) → subpastas + docs. Cada pasta carrega
 * a contagem de docs da subárvore no meta e ⋮/menu de contexto; docs idem.
 * Com busca ativa, pastas sem nenhum doc que case somem (prune).
 */
function buildKnowledgeNodes(
  docs: KnowledgeDoc[],
  folders: KnowledgeFolder[],
  parentId: string | null,
  openIds: ReadonlySet<string>,
  pruneEmpty: boolean,
  folderActions: (folder: KnowledgeFolder) => ArtifactRowAction[],
  docActions: (doc: KnowledgeDoc) => ArtifactRowAction[],
): TreeNode[] {
  return childFolders(folders, parentId).flatMap((folder) => {
    const folderId = KFOLDER(folder.id);
    const subfolders = buildKnowledgeNodes(
      docs,
      folders,
      folder.id,
      openIds,
      pruneEmpty,
      folderActions,
      docActions,
    );
    const own = docs.filter((d) => d.category === folder.id);
    const children: TreeNode[] = [
      ...subfolders,
      ...own.map((doc) => {
        const Icon = KNOWLEDGE_TYPE_ICONS[doc.type];
        return {
          id: KDOC(folder.id, doc.id),
          name: doc.name,
          kind: "file" as const,
          icon: <Icon className="size-3 shrink-0" />,
          actions: docActions(doc),
          source: doc,
        };
      }),
    ];
    if (pruneEmpty && children.length === 0) return [];
    // Contagem da subárvore = docs próprios + somas já calculadas nas filhas.
    const count =
      own.length +
      subfolders.reduce((acc, node) => acc + Number(node.actionsIdle ?? 0), 0);
    return [
      {
        id: folderId,
        name: folder.label,
        kind: "folder" as const,
        icon: folderIcon(openIds.has(folderId)),
        // Contagem no slot do ⋮: em repouso mostra o número; hover vira o menu.
        actionsIdle: String(count),
        actions: folderActions(folder),
        children,
        source: folder,
      },
    ];
  });
}

export function KnowledgeExplorer({
  query,
  usedBy,
  uploadTriggerRef,
  canUpload,
}: {
  /** Busca do header do LibraryView (no lugar das tabs de tema). */
  query: string;
  /** Nomes de squads/experts vinculados a um doc (chips "Usado por" e aviso
      no apagar). Ausente = sem vínculos no contexto. */
  usedBy?: (docId: string) => string[];
  /** O botão "Enviar arquivo" do header dispara o input daqui por este ref. */
  uploadTriggerRef?: { current: (() => void) | null };
  /** Envio de arquivo liberado? Governa as TRÊS portas — o gatilho do header (via
      `uploadTriggerRef`), o item "Enviar arquivo" do menu de contexto e o
      arrastar-e-soltar. Obrigatória de propósito: default liberando seria
      fail-open, e quem decide é o dono da tela (hoje só o mjv-admin cura o
      acervo — ver `canCurateLibrary`). */
  canUpload: boolean;
}) {
  const confirm = useConfirm();
  const [docs, setDocs] = useState<KnowledgeDoc[]>(MOCK_KNOWLEDGE_DOCS);
  // Pastas — estado mock com hierarquia; o seed entra na raiz.
  const [folders, setFolders] = useState<KnowledgeFolder[]>(KNOWLEDGE_FOLDER_SEED);
  // Dialogs de pasta: criar (com pasta-mãe pré-escolhida pelo contexto),
  // renomear e mover (null = fechado).
  const [creating, setCreating] = useState<{ name: string; parentId: string } | null>(
    null,
  );
  const [renaming, setRenaming] = useState<KnowledgeFolder | null>(null);
  const [movingFolder, setMovingFolder] = useState<KnowledgeFolder | null>(null);
  const [folderTarget, setFolderTarget] = useState<string>(ROOT);
  // Doc em renomeação (⋮ Editar — só o nome) e em movimentação (⋮ Mover).
  const [renamingDoc, setRenamingDoc] = useState<KnowledgeDoc | null>(null);
  const [movingDoc, setMovingDoc] = useState<KnowledgeDoc | null>(null);
  const [moveTarget, setMoveTarget] = useState<string>("");
  // Doc aberto no painel de detalhe (null = grid).
  const [selected, setSelected] = useState<KnowledgeDoc | null>(null);
  // Ordenação do grid — controle na linha do "Nova pasta" (padrão favoritos).
  const [sort, setSort] = useState<KnowledgeSort>("recent");
  // Modo edição (lápis): a árvore vira multi-seleção com checkbox e a barra
  // de lote (apagar/mover) entra no rodapé da coluna.
  const [editMode, setEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Dialog de mover em lote (destino compartilha o moveTarget).
  const [movingSelection, setMovingSelection] = useState(false);
  // Pastas abertas na árvore — multi-open (a hierarquia precisa de mãe e filha
  // abertas juntas; o accordion exclusivo dos outros explorers não cabe aqui).
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  // Última pasta aberta/clicada — destino de upload e de docs/pastas novos.
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const searching = query.trim().length > 0;
  const rootFolders = childFolders(folders, null);
  const flatFolders = flattenFolders(folders);

  // Pasta-alvo de uploads/criações: a ativa (se ainda existe) ou a 1ª raiz.
  const targetFolderId =
    (activeFolderId && folders.some((f) => f.id === activeFolderId)
      ? activeFolderId
      : null) ?? rootFolders[0]?.id;

  // Registra o gatilho de upload pro botão do header (padrão ref, sem estado).
  if (uploadTriggerRef) uploadTriggerRef.current = () => fileInputRef.current?.click();

  const toggleFolder = (id: string) => {
    if (searching) return; // árvore forçada aberta durante a busca
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        setActiveFolderId(id.replace(/^kf:/, ""));
      }
      return next;
    });
  };

  /* ── Pastas ── */

  const createFolder = () => {
    if (!creating?.name.trim()) return;
    const folder: KnowledgeFolder = {
      id: crypto.randomUUID(),
      label: creating.name.trim(),
      parentId: creating.parentId === ROOT ? null : creating.parentId,
    };
    setFolders((prev) => [...prev, folder]);
    // Abre o caminho até a pasta nova e a torna o alvo de uploads.
    setOpenIds((prev) => {
      const next = new Set(prev);
      let cursor: string | null = folder.parentId;
      while (cursor) {
        next.add(KFOLDER(cursor));
        cursor = folders.find((f) => f.id === cursor)?.parentId ?? null;
      }
      return next;
    });
    setActiveFolderId(folder.id);
    setCreating(null);
    toast.success("Pasta criada");
  };

  const deleteFolder = async (folder: KnowledgeFolder) => {
    const subtree = folderSubtreeIds(folders, folder.id);
    const hasSubfolders = subtree.length > 1;
    const ok = await confirm({
      title: "Apagar esta pasta?",
      description: hasSubfolders
        ? "As subpastas e os documentos dela saem da biblioteca junto."
        : "Os documentos dela saem da biblioteca junto.",
      confirmLabel: "Apagar",
      tone: "destructive",
    });
    if (!ok) return;
    const gone = new Set(subtree);
    setFolders((prev) => prev.filter((f) => !gone.has(f.id)));
    setDocs((prev) => prev.filter((d) => !gone.has(d.category)));
    setOpenIds((prev) => new Set([...prev].filter((id) => !gone.has(id.replace(/^kf:/, "")))));
    setActiveFolderId((prev) => (prev && gone.has(prev) ? null : prev));
    setSelected((prev) => (prev && gone.has(prev.category) ? null : prev));
    toast.success("Pasta apagada");
  };

  const moveFolder = () => {
    if (!movingFolder) return;
    const parentId = folderTarget === ROOT ? null : folderTarget;
    setFolders((prev) =>
      prev.map((f) => (f.id === movingFolder.id ? { ...f, parentId } : f)),
    );
    setMovingFolder(null);
    toast.success("Pasta movida");
  };

  const folderActions = (folder: KnowledgeFolder): ArtifactRowAction[] => [
    {
      id: "new-subfolder",
      label: "Nova subpasta",
      icon: <FolderPlus className="size-3.5" />,
      onSelect: () => setCreating({ name: "", parentId: folder.id }),
    },
    {
      id: "edit",
      label: "Editar",
      icon: <Pencil className="size-3.5" />,
      onSelect: () => setRenaming(folder),
    },
    {
      id: "move",
      label: "Mover",
      icon: <FolderInput className="size-3.5" />,
      onSelect: () => {
        setMovingFolder(folder);
        setFolderTarget(folder.parentId ?? ROOT);
      },
    },
    {
      id: "delete",
      label: "Apagar",
      icon: <Trash2 className="size-3.5" />,
      tone: "destructive",
      onSelect: () => void deleteFolder(folder),
    },
  ];

  /* ── Docs ── */

  // Atualiza um doc no mock e mantém o painel de detalhe em sincronia.
  const updateDoc = (next: KnowledgeDoc) => {
    setDocs((prev) => prev.map((d) => (d.id === next.id ? next : d)));
    setSelected((prev) => (prev?.id === next.id ? next : prev));
  };

  const moveDocTo = (doc: KnowledgeDoc, folderId: string) => {
    if (doc.category === folderId) return;
    updateDoc({ ...doc, category: folderId });
    toast.success("Documento movido");
  };

  const deleteDoc = async (doc: KnowledgeDoc) => {
    const links = usedBy?.(doc.id) ?? [];
    const ok = await confirm({
      title: "Apagar este documento?",
      description: links.length
        ? `Ele está vinculado a ${links.join(", ")} — o vínculo se desfaz junto.`
        : "Ele sai da biblioteca (e dos vínculos do mock).",
      confirmLabel: "Apagar",
      tone: "destructive",
    });
    if (!ok) return;
    setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    setSelected((prev) => (prev?.id === doc.id ? null : prev));
    toast.success("Documento apagado");
  };

  const handleDownload = (doc: KnowledgeDoc) => {
    if (!downloadDoc(doc)) {
      toast.info("Sem arquivo pra baixar no mock — este doc é só metadados");
    }
  };

  /* ── Modo edição (seleção em lote) ── */

  const toggleEditMode = () => {
    setEditMode((prev) => !prev);
    setSelectedIds(new Set());
    // O painel de detalhe fecha: em edição a área direita mostra o grid.
    setSelected(null);
  };

  const exitEditMode = () => {
    setEditMode(false);
    setSelectedIds(new Set());
  };

  // Ids de nó da árvore (kf:<pasta>/doc:<id>) → ids de doc selecionados.
  const selectedDocIds = () =>
    [...selectedIds].map((id) => id.split("/doc:")[1]).filter(Boolean);

  const deleteSelection = async () => {
    const ids = selectedDocIds();
    if (!ids.length) return;
    const plural = ids.length > 1;
    const ok = await confirm({
      title: plural ? `Apagar ${ids.length} documentos?` : "Apagar este documento?",
      description: plural
        ? "Eles saem da biblioteca (e dos vínculos do mock)."
        : "Ele sai da biblioteca (e dos vínculos do mock).",
      confirmLabel: "Apagar",
      tone: "destructive",
    });
    if (!ok) return;
    const gone = new Set(ids);
    setDocs((prev) => prev.filter((d) => !gone.has(d.id)));
    setSelectedIds(new Set());
    toast.success(plural ? "Documentos apagados" : "Documento apagado");
  };

  const moveSelection = () => {
    const ids = new Set(selectedDocIds());
    if (!ids.size || !moveTarget) return;
    setDocs((prev) =>
      prev.map((d) => (ids.has(d.id) ? { ...d, category: moveTarget } : d)),
    );
    setMovingSelection(false);
    setSelectedIds(new Set());
    toast.success(ids.size > 1 ? "Documentos movidos" : "Documento movido");
  };

  const docActions = (doc: KnowledgeDoc): ArtifactRowAction[] => [
    {
      id: "edit",
      label: "Editar",
      icon: <Pencil className="size-3.5" />,
      // Editar pelo ⋮ mexe SÓ no nome (o resto vive no painel de detalhe).
      onSelect: () => setRenamingDoc({ ...doc }),
    },
    {
      id: "move",
      label: "Mover",
      icon: <FolderInput className="size-3.5" />,
      onSelect: () => {
        setMovingDoc(doc);
        setMoveTarget(doc.category);
      },
    },
    {
      id: "download",
      label: "Baixar",
      icon: <Download className="size-3.5" />,
      onSelect: () => handleDownload(doc),
    },
    {
      id: "delete",
      label: "Apagar",
      icon: <Trash2 className="size-3.5" />,
      tone: "destructive",
      onSelect: () => void deleteDoc(doc),
    },
  ];

  const addFiles = async (files: File[]) => {
    // Guarda única de todas as portas: o input, o ref do header e a dropzone
    // desembocam aqui. Redundante com o que a UI já esconde, e é assim que se
    // quer — esconder botão não é controle de acesso.
    if (!canUpload) return;
    if (!files.length) return;
    if (!targetFolderId) {
      toast.error("Crie uma pasta antes de enviar arquivos");
      return;
    }
    const incoming = await Promise.all(files.map((f) => docFromFile(f, targetFolderId)));
    // Novos entram na frente (o usuário vê o que acabou de subir).
    setDocs((prev) => [...incoming, ...prev]);
  };

  // Dropzone compartilhada (mesma dos anexos do composer). Os handlers só são
  // ligados ao contêiner quando o envio é permitido (ver o `{...}` lá embaixo):
  // sem eles `isDragging` nunca vira true e o overlay "Solte os arquivos aqui"
  // não aparece — nada de convite para uma ação que seria descartada.
  const { isDragging, dropHandlers } = useFileDropZone((files) => void addFiles(files));

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    void addFiles(Array.from(e.target.files ?? []));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  /* ── Árvore e grid ── */

  const filtered = docs.filter((d) => matchesKnowledgeSearch(d, query));
  const visible = sortKnowledgeDocs(filtered, sort);

  const treeNodes = useMemo(
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as factories de
    // actions são recriadas por render, mas só dependem de folders/confirm.
    () =>
      buildKnowledgeNodes(
        searching ? filtered : docs,
        folders,
        null,
        openIds,
        searching,
        folderActions,
        docActions,
      ),
    [docs, folders, openIds, query],
  );

  // Buscando, a árvore fica toda aberta (o prune já limitou ao que casa).
  const effectiveOpenIds = searching
    ? new Set(folders.map((f) => KFOLDER(f.id)))
    : openIds;

  /** Itens de menu compartilhados entre ⋮ e clique direito (mesmas ações). */
  const actionMenuItems = (actions: ArtifactRowAction[]) =>
    actions.map((action) => (
      <ContextMenuItem
        key={action.id}
        variant={action.tone === "destructive" ? "destructive" : "default"}
        onSelect={action.onSelect}
      >
        {action.icon}
        {action.label}
      </ContextMenuItem>
    ));

  /** Menu de contexto por nó da árvore: pasta e doc reusam as ações do ⋮. */
  const renderNodeContextMenu = (node: TreeNode) => {
    if (node.kind === "folder") return actionMenuItems(folderActions(node.source as KnowledgeFolder));
    if (node.kind === "file") return actionMenuItems(docActions(node.source as KnowledgeDoc));
    return null;
  };

  /** Itens do menu das áreas vazias (árvore e grid). */
  const backgroundMenuItems = (
    <>
      <ContextMenuItem onSelect={() => setCreating({ name: "", parentId: targetFolderId ?? ROOT })}>
        <FolderPlus className="size-3.5" />
        Nova pasta
      </ContextMenuItem>
      {canUpload && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => fileInputRef.current?.click()}>
            <Upload className="size-3.5" />
            Enviar arquivo
          </ContextMenuItem>
        </>
      )}
    </>
  );

  return (
    <div className="flex h-full min-h-0 flex-1">
      {/* Coluna-árvore (260px): pastas aninhadas → docs, mesmo master-detail
          dos outros explorers. Clicar num doc abre o detalhe à direita;
          clique direito na área vazia cria pasta/doc. */}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <aside
            aria-label="Pastas da biblioteca"
            className="flex h-full w-[260px] shrink-0 flex-col border-r border-border"
          >
            <ScrollArea className="min-h-0 flex-1">
              {/* pt-6 alinha o 1º item com o topo do 1º card (grid usa p-6). */}
              <div className="px-3 pb-3 pt-6">
                {/* Linha de comando da coluna (padrão painel de favoritos):
                    criar pasta à esquerda; ordenar e modo edição na ponta. */}
                <div className="mb-1 flex items-center gap-0.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    className="min-w-0 flex-1 justify-start gap-1.5 text-muted-foreground"
                    onClick={() => setCreating({ name: "", parentId: ROOT })}
                  >
                    <FolderPlus className="size-3.5" />
                    Nova pasta
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="xs"
                        variant="ghost"
                        aria-label="Ordenar"
                        className="size-7 shrink-0 p-0 text-muted-foreground"
                      >
                        <ArrowUpDown className="size-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent size="xs" align="end" className="w-40">
                      {KNOWLEDGE_SORTS.map((s) => (
                        <DropdownMenuItem key={s.id} onSelect={() => setSort(s.id)}>
                          {s.label}
                          {sort === s.id && <Check className="ml-auto size-3.5" />}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label="Editar seleção"
                    aria-pressed={editMode}
                    onClick={toggleEditMode}
                    className={cn(
                      "size-7 shrink-0 p-0 text-muted-foreground",
                      editMode && "bg-accent/15 text-foreground",
                    )}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                </div>
                {/* Barra de lote do modo edição, logo abaixo da linha de
                    comando (empurra as pastas): X sai, ações valem pros
                    docs marcados. */}
                {editMode && (
                  <div className="mb-1 flex items-center gap-0.5 rounded-md border border-border px-1 py-0.5">
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label="Sair da seleção"
                      onClick={exitEditMode}
                      className="size-6 shrink-0 p-0 text-muted-foreground"
                    >
                      <X className="size-3.5" />
                    </Button>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                      {selectedIds.size} selecionado{selectedIds.size === 1 ? "" : "s"}
                    </span>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label="Apagar selecionados"
                      disabled={selectedIds.size === 0}
                      onClick={() => void deleteSelection()}
                      className="size-6 shrink-0 p-0 text-muted-foreground"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label="Mover selecionados"
                      disabled={selectedIds.size === 0}
                      onClick={() => {
                        setMoveTarget(rootFolders[0]?.id ?? "");
                        setMovingSelection(true);
                      }}
                      className="size-6 shrink-0 p-0 text-muted-foreground"
                    >
                      <FolderInput className="size-3.5" />
                    </Button>
                  </div>
                )}
                <ArtifactTree
                  nodes={treeNodes}
                  mode={editMode ? "select" : "navigate"}
                  size="xs"
                  openIds={effectiveOpenIds}
                  onToggleOpen={toggleFolder}
                  {...(editMode
                    ? {
                        selectedIds,
                        // Só docs contam (pasta vazia não vira "folha" marcada).
                        onSelectionChange: (next: Set<string>) =>
                          setSelectedIds(
                            new Set([...next].filter((id) => id.includes("/doc:"))),
                          ),
                      }
                    : {
                        selectedId: selected
                          ? KDOC(selected.category, selected.id)
                          : undefined,
                        onActivate: (node: TreeNode) => {
                          if (node.kind === "file")
                            setSelected(node.source as KnowledgeDoc);
                          // Clicar numa pasta (mesmo vazia) a torna alvo de uploads.
                          if (node.kind === "folder")
                            setActiveFolderId((node.source as KnowledgeFolder).id);
                        },
                      })}
                  renderContextMenu={renderNodeContextMenu}
                  nodeDragData={(node) =>
                    node.kind === "file" ? (node.source as KnowledgeDoc).id : undefined
                  }
                  onNodeDrop={(node, docId) => {
                    const doc = docs.find((d) => d.id === docId);
                    if (doc) moveDocTo(doc, (node.source as KnowledgeFolder).id);
                  }}
                />
              </div>
            </ScrollArea>
          </aside>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-48">{backgroundMenuItems}</ContextMenuContent>
      </ContextMenu>
      <div
        className="relative flex h-full min-h-0 flex-1 flex-col"
        {...(canUpload ? dropHandlers : {})}
      >
        {isDragging && (
          <div className="pointer-events-none absolute inset-3 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-accent/5">
            <div className="flex items-center gap-2 text-sm text-accent-foreground">
              <FolderUp className="size-4" />
              Solte os arquivos aqui
            </div>
          </div>
        )}
        {canUpload && (
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={UPLOAD_ACCEPT}
            className="hidden"
            aria-label="Enviar arquivo"
            onChange={handleFileInput}
          />
        )}
        {selected ? (
          <KnowledgeDocPanel
            doc={selected}
            usedBy={usedBy?.(selected.id)}
            folders={flatFolders.map(({ folder, depth }) => ({
              id: folder.id,
              label: "  ".repeat(depth) + folder.label,
            }))}
            onDownload={() => handleDownload(selected)}
            onClose={() => setSelected(null)}
            // Salvar não fecha mais o painel: sincroniza o doc (grid + árvore +
            // detalhe) e avisa; quem fecha é o X (onClose).
            onSave={(next) => {
              updateDoc(next);
              toast.success("Documento atualizado");
            }}
          />
        ) : (
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-4 p-6">
                  {visible.length === 0 ? (
                    <p className="py-12 text-center text-sm text-muted-foreground">
                      {canUpload
                        ? "Nenhum documento por aqui. Ajuste a busca ou envie um arquivo."
                        : "Nenhum documento por aqui. Ajuste a busca."}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                      {visible.map((doc) => (
                        <KnowledgeDocCard
                          key={doc.id}
                          doc={doc}
                          onOpen={setSelected}
                          categoryLabel={folders.find((f) => f.id === doc.category)?.label}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </ScrollArea>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-48">{backgroundMenuItems}</ContextMenuContent>
          </ContextMenu>
        )}
      </div>

      {/* Criar pasta (botão da árvore, clique direito ou ⋮ Nova subpasta). */}
      <Dialog open={creating !== null} onOpenChange={(open) => !open && setCreating(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Nova pasta</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="kfolder-new-name">Nome da pasta</Label>
              <Input
                id="kfolder-new-name"
                value={creating?.name ?? ""}
                autoFocus
                onChange={(e) =>
                  setCreating((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                }
                onKeyDown={(e) => e.key === "Enter" && createFolder()}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="kfolder-new-parent">Dentro de</Label>
              <Select
                value={creating?.parentId ?? ROOT}
                onValueChange={(v) =>
                  setCreating((prev) => (prev ? { ...prev, parentId: v } : prev))
                }
              >
                <SelectTrigger id="kfolder-new-parent" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ROOT}>Raiz da biblioteca</SelectItem>
                  {flatFolders.map(({ folder, depth }) => (
                    <SelectItem key={folder.id} value={folder.id}>
                      {"  ".repeat(depth) + folder.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreating(null)}>
              Cancelar
            </Button>
            <Button disabled={!creating?.name.trim()} onClick={createFolder}>
              Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Renomear doc (⋮ Editar — só o nome). */}
      <Dialog
        open={renamingDoc !== null}
        onOpenChange={(open) => !open && setRenamingDoc(null)}
      >
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Editar documento</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kdoc-rename">Nome do documento</Label>
            <Input
              id="kdoc-rename"
              value={renamingDoc?.name ?? ""}
              onChange={(e) =>
                setRenamingDoc((prev) => (prev ? { ...prev, name: e.target.value } : prev))
              }
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRenamingDoc(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!renamingDoc?.name.trim()}
              onClick={() => {
                if (!renamingDoc) return;
                updateDoc({ ...renamingDoc, name: renamingDoc.name.trim() });
                setRenamingDoc(null);
              }}
            >
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mover doc de pasta (⋮ Mover ou arrastar na árvore). */}
      <Dialog open={movingDoc !== null} onOpenChange={(open) => !open && setMovingDoc(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Mover documento</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kdoc-move">Pasta de destino</Label>
            <Select value={moveTarget} onValueChange={setMoveTarget}>
              <SelectTrigger id="kdoc-move" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {flatFolders.map(({ folder, depth }) => (
                  <SelectItem key={folder.id} value={folder.id}>
                    {"  ".repeat(depth) + folder.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setMovingDoc(null)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                if (!movingDoc) return;
                moveDocTo(movingDoc, moveTarget);
                setMovingDoc(null);
              }}
            >
              Mover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mover docs selecionados (barra de lote do modo edição). */}
      <Dialog open={movingSelection} onOpenChange={(open) => !open && setMovingSelection(false)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Mover selecionados</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kdocs-move">Pasta de destino</Label>
            <Select value={moveTarget} onValueChange={setMoveTarget}>
              <SelectTrigger id="kdocs-move" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {flatFolders.map(({ folder, depth }) => (
                  <SelectItem key={folder.id} value={folder.id}>
                    {"  ".repeat(depth) + folder.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setMovingSelection(false)}>
              Cancelar
            </Button>
            <Button onClick={moveSelection}>Mover</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Renomear pasta (Editar do ⋮/clique direito). */}
      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Editar pasta</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kfolder-name">Nome da pasta</Label>
            <Input
              id="kfolder-name"
              value={renaming?.label ?? ""}
              onChange={(e) =>
                setRenaming((prev) => (prev ? { ...prev, label: e.target.value } : prev))
              }
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRenaming(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!renaming?.label.trim()}
              onClick={() => {
                if (!renaming) return;
                setFolders((prev) =>
                  prev.map((f) =>
                    f.id === renaming.id ? { ...f, label: renaming.label.trim() } : f,
                  ),
                );
                setRenaming(null);
              }}
            >
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mover pasta (⋮ Mover) — raiz ou outra pasta fora da própria subárvore. */}
      <Dialog
        open={movingFolder !== null}
        onOpenChange={(open) => !open && setMovingFolder(null)}
      >
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Mover pasta</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kfolder-move">Mover para</Label>
            <Select value={folderTarget} onValueChange={setFolderTarget}>
              <SelectTrigger id="kfolder-move" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ROOT}>Raiz da biblioteca</SelectItem>
                {(movingFolder ? moveFolderTargets(folders, movingFolder) : []).map(
                  (folder) => (
                    <SelectItem key={folder.id} value={folder.id}>
                      {folder.label}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setMovingFolder(null)}>
              Cancelar
            </Button>
            <Button onClick={moveFolder}>Mover</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
