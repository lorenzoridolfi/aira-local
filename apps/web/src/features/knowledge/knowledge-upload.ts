import type { KnowledgeDoc, KnowledgeDocType } from "./knowledge-nav";

const TYPES: KnowledgeDocType[] = ["pdf", "docx", "xlsx", "md", "txt"];

/** Tipos cujo conteúdo é texto legível — lidos no upload pro preview/edição. */
const TEXT_TYPES = new Set<KnowledgeDocType>(["md", "txt"]);

/**
 * File → KnowledgeDoc do mock. `folderId` é a pasta de destino já resolvida
 * pelo caller (pasta ativa da árvore, com fallback na primeira raiz).
 * md/txt têm o conteúdo lido na hora (preview/código funcionam pro upload);
 * objectURL só pra pdf (preview no iframe).
 */
export async function docFromFile(file: File, folderId: string): Promise<KnowledgeDoc> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = (TYPES as string[]).includes(ext) ? (ext as KnowledgeDocType) : "txt";
  return {
    id: crypto.randomUUID(),
    name: file.name,
    type,
    category: folderId,
    description: "",
    tags: [],
    size: file.size,
    updatedAt: new Date().toISOString().slice(0, 10),
    content: TEXT_TYPES.has(type) ? await file.text() : undefined,
    url: type === "pdf" ? URL.createObjectURL(file) : undefined,
  };
}

/** MIME do download por tipo de texto (md ganha o seu; o resto cai em plain). */
const TEXT_MIME: Partial<Record<KnowledgeDocType, string>> = {
  md: "text/markdown",
  txt: "text/plain",
};

/**
 * Baixa o doc pro disco: usa o arquivo original quando ele está no navegador
 * (objectURL de upload) ou um Blob do `content` (md/txt). Docs do seed sem
 * arquivo nem conteúdo não têm o que baixar — retorna false e o caller avisa.
 */
export function downloadDoc(doc: KnowledgeDoc): boolean {
  let href = doc.url;
  let revoke = false;
  if (!href) {
    if (doc.content === undefined) return false;
    href = URL.createObjectURL(
      new Blob([doc.content], { type: TEXT_MIME[doc.type] ?? "text/plain" }),
    );
    revoke = true;
  }
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = doc.name;
  anchor.click();
  if (revoke) URL.revokeObjectURL(href);
  return true;
}
