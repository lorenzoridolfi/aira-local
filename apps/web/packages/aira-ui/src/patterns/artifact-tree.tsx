"use client";

import { Fragment, useState, type ReactElement, type ReactNode } from "react";
import { cn } from "../lib/utils";
import {
  ArtifactRow,
  type ArtifactItemSize,
  type ArtifactRowAction,
} from "../components/artifact-row";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "../components/context-menu";

/**
 * ArtifactTree — pattern de render recursivo de TreeNode[] sobre a primitiva
 * ArtifactRow, em duas modalidades:
 *
 *  - mode="select" (default): multi-seleção com checkbox. Seleção controlada
 *    pelo pai como conjunto de ids de FOLHA; pastas derivam estado e alterná-las
 *    marca/limpa todas as folhas. Posição do checkbox via `selectionPosition`.
 *
 *  - mode="navigate": navegação/preview (sem checkbox). Clicar um nó com
 *    `source` dispara `onActivate(node)` (e expande, se tiver filhos); nós sem
 *    `source` (agrupadores) só expandem. `selectedId` destaca o nó atual.
 *
 * O expandir/recolher é estado interno por default; `defaultOpenIds` semeia
 * quais pastas começam abertas (só vale no 1º render). Para árvores que precisam
 * de política própria de expansão (accordion exclusivo, auto-open por seleção
 * externa), passe `openIds` (controlado): o pai vira a fonte da verdade e recebe
 * cada toggle via `onToggleOpen(id)`.
 */

export interface TreeNode {
  id: string;
  name: string;
  // Union alargado no port do web: além dos kinds do web-demo, preserva os
  // literais que ExpertsExplorerPanel/squad-tree do web já usam ("artifact",
  // "persona-user", "persona-file"). O pattern só ramifica em kind === "folder".
  kind?:
    | "folder"
    | "file"
    | "skill"
    | "expert"
    | "squad"
    | "research"
    | "artifact"
    | "persona-user"
    | "persona-file";
  /** Ícone/avatar já resolvido (slot) — mantém a primitiva agnóstica do resolver. */
  icon?: ReactNode;
  /** Metadados opcionais para a coluna secundária (tag · tamanho · data). */
  meta?: ReactNode;
  /** Ações do menu ⋮ da linha (hover) — repassadas ao ArtifactRow. */
  actions?: ArtifactRowAction[];
  /** Conteúdo do slot do ⋮ em repouso (ex.: contagem da pasta) — repassado. */
  actionsIdle?: ReactNode;
  children?: TreeNode[];
  /** `false` = agrupador sem checkbox no modo `select`: a linha só abre e fecha, e
      as folhas dentro dela seguem marcáveis. Para a pasta que não é escolha, e
      sim o rótulo do que se escolhe dentro (Métodos e Dossiês da coluna do
      agente em edição). Omitido, toda linha tem checkbox. */
  selectable?: boolean;
  /** Payload original p/ adapter reverso (ex.: reconstruir um AttachmentRef). */
  source?: unknown;
}

/** Estado de um checkbox de nó: marcado, desmarcado ou parcial. */
export type CheckState = boolean | "indeterminate";

/** Ids de todas as folhas de um nó (a si próprio, se não tiver filhos). */
export function leafIds(node: TreeNode): string[] {
  return node.children && node.children.length > 0 ? node.children.flatMap(leafIds) : [node.id];
}

/**
 * Estado derivado do checkbox de um nó a partir do conjunto de folhas marcadas:
 * nenhuma → false; todas → true; parte → "indeterminate".
 */
export function nodeCheckState(node: TreeNode, selected: ReadonlySet<string>): CheckState {
  const leaves = leafIds(node);
  const on = leaves.filter((id) => selected.has(id)).length;
  if (on === 0) return false;
  if (on === leaves.length) return true;
  return "indeterminate";
}

/**
 * Alterna a seleção de um nó inteiro: se todas as folhas já estão marcadas,
 * limpa todas; caso contrário (vazio ou parcial), marca todas. Sempre devolve
 * um novo Set — a seleção vive como conjunto de ids de FOLHAS.
 */
export function toggleNode(node: TreeNode, selected: ReadonlySet<string>): Set<string> {
  const leaves = leafIds(node);
  const allOn = leaves.every((id) => selected.has(id));
  const next = new Set(selected);
  for (const id of leaves) {
    if (allOn) next.delete(id);
    else next.add(id);
  }
  return next;
}

/** Abre ou fecha o nó `id` num conjunto controlado de `openIds`. Sempre devolve um novo Set. */
export function toggleOpen(open: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(open);
  if (!next.delete(id)) next.add(id);
  return next;
}

const EMPTY: ReadonlySet<string> = new Set();

/** Respiro vertical entre as linhas (proporcional à densidade) — as rows têm
    canto arredondado e realce no hover, então não devem encostar. */
const ROW_GAP: Record<ArtifactItemSize, string> = {
  xs: "gap-0.5",
  sm: "gap-1",
  md: "gap-1.5",
};

export interface ArtifactTreeProps {
  nodes: TreeNode[];
  size?: ArtifactItemSize;
  mode?: "select" | "navigate";
  /** Pastas abertas no 1º render (não-controlado). Útil quando a árvore deve
      iniciar expandida — ex.: explorador de sessão sempre aberto. */
  defaultOpenIds?: ReadonlySet<string>;
  /** Expansão controlada (opt-in). Fornecido, a árvore deixa de manter estado
      interno de abrir/fechar: o pai é a fonte da verdade e recebe cada intenção
      de toggle via `onToggleOpen`, podendo aplicar política própria (accordion
      exclusivo, auto-open por seleção externa). Omitido, a expansão é interna
      (semeada por `defaultOpenIds`). */
  openIds?: ReadonlySet<string>;
  /** [controlado] Intenção de abrir/fechar o nó `id`; o pai atualiza `openIds`
      aplicando sua política. Ignorado no modo não-controlado. */
  onToggleOpen?: (id: string) => void;
  // select
  selectedIds?: ReadonlySet<string>;
  onSelectionChange?: (next: Set<string>) => void;
  selectionPosition?: "leading" | "trailing";
  // navigate
  selectedId?: string;
  onActivate?: (node: TreeNode) => void;
  /** Menu de contexto (clique direito) da linha: retorne os itens
      (ContextMenuItem/Separator…) do nó, ou null p/ nós sem menu. O pattern
      embrulha com ContextMenu/Trigger/Content do DS. */
  renderContextMenu?: (node: TreeNode) => ReactNode;
  /** DnD: payload de arrasto do nó (ex.: id do doc). undefined = não arrastável. */
  nodeDragData?: (node: TreeNode) => string | undefined;
  /** DnD: payload solto sobre um nó-pasta (kind "folder"). Presente, as pastas
      viram alvo de drop com realce no drag-over. */
  onNodeDrop?: (node: TreeNode, data: string) => void;
}

/** Casca por linha: DnD (arrastar folhas / soltar em pastas) e menu de
    contexto. Sem nenhuma das features, devolve a linha crua — DOM idêntico. */
function RowShell({
  node,
  children,
  renderContextMenu,
  nodeDragData,
  onNodeDrop,
}: {
  node: TreeNode;
  children: ReactNode;
  renderContextMenu?: (node: TreeNode) => ReactNode;
  nodeDragData?: (node: TreeNode) => string | undefined;
  onNodeDrop?: (node: TreeNode, data: string) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const dragData = nodeDragData?.(node);
  const droppable = !!onNodeDrop && node.kind === "folder";
  const menu = renderContextMenu?.(node);

  let content = children;
  if (dragData !== undefined || droppable || menu) {
    content = (
      <div
        // Linha com menu próprio não deixa o clique direito subir pro menu
        // de contexto da área vazia (o consumidor pode aninhar os dois).
        onContextMenu={menu ? (e) => e.stopPropagation() : undefined}
        draggable={dragData !== undefined || undefined}
        onDragStart={
          dragData !== undefined
            ? (e) => {
                e.dataTransfer.setData("text/plain", dragData);
                e.dataTransfer.effectAllowed = "move";
              }
            : undefined
        }
        onDragOver={
          droppable
            ? (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDragOver(true);
              }
            : undefined
        }
        onDragLeave={droppable ? () => setDragOver(false) : undefined}
        onDrop={
          droppable
            ? (e) => {
                e.preventDefault();
                setDragOver(false);
                const data = e.dataTransfer.getData("text/plain");
                if (data) onNodeDrop?.(node, data);
              }
            : undefined
        }
        className={cn("rounded-md", dragOver && "bg-accent/10 ring-1 ring-accent")}
      >
        {content}
      </div>
    );
  }

  if (!menu) return <>{content}</>;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{content as ReactElement}</ContextMenuTrigger>
      <ContextMenuContent className="w-48">{menu}</ContextMenuContent>
    </ContextMenu>
  );
}

export function ArtifactTree({
  nodes,
  size = "sm",
  mode = "select",
  defaultOpenIds,
  openIds,
  onToggleOpen,
  selectedIds = EMPTY,
  onSelectionChange,
  selectionPosition = "leading",
  selectedId,
  onActivate,
  renderContextMenu,
  nodeDragData,
  onNodeDrop,
}: ArtifactTreeProps) {
  const controlled = openIds !== undefined;
  const [internalOpenIds, setInternalOpenIds] = useState<Set<string>>(
    () => new Set(defaultOpenIds ?? EMPTY),
  );
  const currentOpen = controlled ? openIds : internalOpenIds;

  const alternar = (id: string) => {
    if (controlled) onToggleOpen?.(id);
    else setInternalOpenIds((prev) => toggleOpen(prev, id));
  };

  const renderNodes = (list: TreeNode[], level: number): ReactNode =>
    list.map((node) => {
      const hasChildren = !!node.children?.length;
      const open = currentOpen.has(node.id);

      let row: ReactNode;
      if (mode === "navigate") {
        const selectable = node.source !== undefined;
        row = (
          <ArtifactRow
            label={node.name}
            size={size}
            leading={node.icon}
            meta={node.meta}
            actions={node.actions}
            actionsIdle={node.actionsIdle}
            level={level}
            selected={selectedId !== undefined && node.id === selectedId}
            expandable={hasChildren}
            open={open}
            onToggleOpen={
              hasChildren
                ? () => {
                    alternar(node.id);
                    if (selectable) onActivate?.(node);
                  }
                : undefined
            }
            onActivate={!hasChildren && selectable ? () => onActivate?.(node) : undefined}
          />
        );
      } else {
        row = (
          <ArtifactRow
            label={node.name}
            size={size}
            leading={node.icon}
            meta={node.meta}
            actions={node.actions}
            actionsIdle={node.actionsIdle}
            level={level}
            selection={
              node.selectable === false
                ? undefined
                : {
                    checked: nodeCheckState(node, selectedIds),
                    onChange: () => onSelectionChange?.(toggleNode(node, selectedIds)),
                    position: selectionPosition,
                  }
            }
            expandable={hasChildren}
            open={open}
            onToggleOpen={() => alternar(node.id)}
          />
        );
      }

      return (
        <Fragment key={node.id}>
          <RowShell
            node={node}
            renderContextMenu={renderContextMenu}
            nodeDragData={nodeDragData}
            onNodeDrop={onNodeDrop}
          >
            {row}
          </RowShell>
          {hasChildren && open && renderNodes(node.children!, level + 1)}
        </Fragment>
      );
    });

  return <div className={`flex flex-col ${ROW_GAP[size]}`}>{renderNodes(nodes, 0)}</div>;
}
