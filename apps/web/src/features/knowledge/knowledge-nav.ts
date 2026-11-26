/**
 * Base de conhecimento (/canvas/squads/knowledge) — tipos, pastas e busca.
 *
 * As pastas viraram estado vivo com hierarquia (parentId): o catálogo aqui é
 * só o SEED do mock. `category` de um doc é o id da pasta onde ele mora —
 * string aberta, porque o usuário cria/apaga pastas. Estado mock em memória —
 * ver spec docs/superpowers/specs/2026-07-20-knowledge-library-design.md.
 */

export type KnowledgeDocType = "pdf" | "docx" | "xlsx" | "md" | "txt";

export interface KnowledgeDoc {
  id: string;
  name: string;
  type: KnowledgeDocType;
  /** Id da pasta onde o doc mora. Aberto — o usuário cria pastas novas, e os
      ids do seed ("regulation", "market", …) seguem valendo. */
  category: string;
  description: string;
  tags: string[];
  /** bytes */
  size: number;
  /** ISO date (YYYY-MM-DD) */
  updatedAt: string;
  /** Conteúdo em texto — só md/txt (preview e edição). */
  content?: string;
  /** objectURL de upload nesta sessão — preview de pdf. */
  url?: string;
}

/** Uma pasta da biblioteca — renomeável, apagável e aninhável no mock. */
export interface KnowledgeFolder {
  id: string;
  label: string;
  /** Pasta-mãe (null = raiz da biblioteca). */
  parentId: string | null;
}

export const KNOWLEDGE_CATEGORIES: Array<{ id: string; label: string }> = [
  { id: "regulation", label: "Regulação & compliance" },
  { id: "market", label: "Mercado" },
  { id: "products", label: "Produtos" },
  { id: "processes", label: "Processos" },
  { id: "research", label: "Pesquisas" },
];

/** Seed do estado de pastas do explorer — catálogo na raiz. */
export const KNOWLEDGE_FOLDER_SEED: KnowledgeFolder[] = KNOWLEDGE_CATEGORIES.map(
  (c) => ({ id: c.id, label: c.label, parentId: null }),
);

export type KnowledgeCategoryFilter = string | "all";

export const KNOWLEDGE_CATEGORY_FILTERS: Array<{
  id: KnowledgeCategoryFilter;
  label: string;
}> = [{ id: "all", label: "Todas" }, ...KNOWLEDGE_CATEGORIES];

/** Rótulo do tema de um doc (fallback no id, que nunca deve acontecer). */
export function knowledgeCategoryLabel(category: string): string {
  return KNOWLEDGE_CATEGORIES.find((c) => c.id === category)?.label ?? category;
}

/* ── Hierarquia de pastas ── */

/** Filhas diretas de `parentId` (null = raiz), na ordem do estado. */
export function childFolders(
  folders: KnowledgeFolder[],
  parentId: string | null,
): KnowledgeFolder[] {
  return folders.filter((f) => f.parentId === parentId);
}

/** Ids da subárvore de `rootId` (a própria pasta + todas as descendentes) —
    usado por apagar recursivo e pelo bloqueio de mover pasta pra dentro dela. */
export function folderSubtreeIds(folders: KnowledgeFolder[], rootId: string): string[] {
  const ids = [rootId];
  for (const child of childFolders(folders, rootId)) {
    ids.push(...folderSubtreeIds(folders, child.id));
  }
  return ids;
}

/** As ordens do acervo de Dossiês/Conhecimento. Métodos perdeu a sua em 18/09
    (ver `ShelfCommandRow`); esta tela, no Plataform, ainda a oferece. */
export const KNOWLEDGE_SORTS: Array<{ id: KnowledgeSort; label: string }> = [
  { id: "recent", label: "Mais recentes" },
  { id: "name", label: "Nome" },
  { id: "size", label: "Tamanho" },
];

/** As pastas da raiz até `folderId`, ela inclusive; vazio se ela não existe.
    O primeiro elemento é o DOSSIÊ da pasta, o que a coluna da esquerda lista,
    e o caminho inteiro é a trilha. O teto de voltas é a guarda contra um ciclo
    que o `moveFolderTargets` já impede. */
export function folderPath(
  folders: KnowledgeFolder[],
  folderId: string | null,
): KnowledgeFolder[] {
  const path: KnowledgeFolder[] = [];
  let cursor = folderId;
  while (cursor && path.length < folders.length) {
    const folder = folders.find((f) => f.id === cursor);
    if (!folder) break;
    path.unshift(folder);
    cursor = folder.parentId;
  }
  return path;
}

/** Destinos válidos ao mover `folder`: qualquer pasta fora da sua subárvore
    (mover pra dentro de si mesma criaria ciclo). A raiz entra por fora. */
export function moveFolderTargets(
  folders: KnowledgeFolder[],
  folder: KnowledgeFolder,
): KnowledgeFolder[] {
  const blocked = new Set(folderSubtreeIds(folders, folder.id));
  return folders.filter((f) => !blocked.has(f.id));
}

/* ── Ordenação do grid ── */

export type KnowledgeSort = "recent" | "name" | "size";

/** Cópia ordenada pro grid: recentes (updatedAt desc), nome (pt-BR) ou
    tamanho (desc). Não muta a lista de entrada. */
export function sortKnowledgeDocs(
  docs: KnowledgeDoc[],
  sort: KnowledgeSort,
): KnowledgeDoc[] {
  const next = [...docs];
  switch (sort) {
    case "name":
      return next.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    case "size":
      return next.sort((a, b) => b.size - a.size);
    case "recent":
    default:
      return next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

/** Busca da toolbar: nome, descrição e tags, sem case. Query vazia passa tudo. */
export function matchesKnowledgeSearch(doc: KnowledgeDoc, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [doc.name, doc.description, ...doc.tags].some((s) =>
    s.toLowerCase().includes(q),
  );
}
