import { Folder, Shapes } from "lucide-react";
import { MOCK_SQUAD_DELIVERABLES, MOCK_WORKSPACES } from "@/mocks"; // @mock
import type { TreeNode } from "@aira/ui/patterns/artifact-tree";
import type { AttachmentRef } from "./types";
import { deliverableArtifactRef, spaceRef } from "./helpers";

/**
 * Adapter específico do modal "Itens criados": constrói os TreeNode[] das duas
 * categorias a partir dos mocks e mantém o mapa id-de-folha → AttachmentRef
 * para reconstruir a seleção no Salvar (reusa os helpers para preservar
 * labels/ids exatamente como o resto do app espera).
 */

// Ícones de item seguem a convenção do app: tom neutro (cinza), não semântico.
const ICON = "size-3.5 shrink-0 text-muted-foreground";

export interface PickerModel {
  qualiNodes: TreeNode[];
  deliverableNodes: TreeNode[];
  spaceNodes: TreeNode[];
  refById: Map<string, AttachmentRef>;
}

export function buildPickerModel(): PickerModel {
  const refById = new Map<string, AttachmentRef>();

  // Pesquisa Quali removida do demo — sem nós de pesquisa no picker.
  const qualiNodes: TreeNode[] = [];

  const leaf = (file: string, folder: string | null, d: (typeof MOCK_SQUAD_DELIVERABLES)[number]): TreeNode => {
    const ref = deliverableArtifactRef(d, folder, file);
    refById.set(ref.id, ref);
    return { id: ref.id, name: ref.label, kind: "file", source: ref };
  };

  const deliverableNodes: TreeNode[] = MOCK_SQUAD_DELIVERABLES.map((d) => ({
    id: d.id,
    name: d.name,
    kind: "folder",
    icon: <Shapes className={ICON} />,
    children: [
      // arquivos soltos (ex.: entregável final) — folhas diretas, fora de pasta
      ...(d.files ?? []).map((file) => leaf(file, null, d)),
      // pastas (ex.: Fases do processo)
      ...d.folders.map((folder) => ({
        id: `${d.id}::${folder.name}`,
        name: folder.name,
        kind: "folder" as const,
        icon: <Folder className={ICON} />,
        children: folder.files.map((file) => leaf(file, folder.name, d)),
      })),
    ],
  }));

  // Espaços — folhas planas (não-expansíveis), sem ícone (regra "ícone só na mãe").
  const spaceNodes: TreeNode[] = MOCK_WORKSPACES.map((w) => {
    const ref = spaceRef(w.id, w.name);
    refById.set(ref.id, ref);
    return { id: ref.id, name: w.name, source: ref } satisfies TreeNode;
  });

  return { qualiNodes, deliverableNodes, spaceNodes, refById };
}

/** Reconstrói os AttachmentRef[] a partir dos ids de folha selecionados. */
export function refsFromIds(ids: Iterable<string>): AttachmentRef[] {
  const { refById } = buildPickerModel();
  const out: AttachmentRef[] = [];
  for (const id of ids) {
    const ref = refById.get(id);
    if (ref) out.push(ref);
  }
  return out;
}
