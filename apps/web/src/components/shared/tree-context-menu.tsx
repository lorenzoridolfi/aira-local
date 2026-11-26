import { ContextMenuItem } from "@aira/ui/components/context-menu";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import type { TreeNode } from "@aira/ui/patterns/artifact-tree";

/**
 * O clique direito de uma linha de árvore: os MESMOS itens do ⋮ dela, para as colunas das
 * bibliotecas se comportarem igual (21/10, o usuário apontou que só Dossiês fazia isso).
 * Era um par de funções dentro do `KnowledgeExplorer`; Anexos e Dossiês do cliente
 * precisaram do mesmo, e virou peça.
 */
export function itensDoMenu(actions: readonly ArtifactRowAction[]) {
  return actions.map((action) => (
    <ContextMenuItem
      key={action.id}
      variant={action.tone === "destructive" ? "destructive" : "default"}
      onSelect={action.onSelect}
    >
      {action.icon}
      {action.label}
    </ContextMenuItem>
  ));
}

/** Para o `renderContextMenu` do `ArtifactTree`: a linha sem ação não abre menu. */
export function menuDoNo(node: TreeNode) {
  return node.actions && node.actions.length > 0 ? itensDoMenu(node.actions) : null;
}
