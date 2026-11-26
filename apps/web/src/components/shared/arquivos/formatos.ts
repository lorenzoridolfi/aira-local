/**
 * Os formatos de arquivo que o app envia ao api-app, numa lista só. Até 23/10 cada tela
 * tinha a sua (`KnowledgePanel`, o menu de anexos, o contexto do cliente), e o seletor do
 * Espaço escondia formatos que o backend aceitava.
 */

export const UPLOAD_MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024;

/** O tipo de cada extensão aceita. O api-app (`config/constants.ts`) aceita os mesmos
    tipos, e lê o texto de cada um sem serviço externo, menos PDF e imagem. */
const MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".html": "text/html",
  ".htm": "text/html",
};

export const UPLOAD_ALLOWED_MIME_TYPES = new Set(Object.values(MIME_BY_EXTENSION));

export const UPLOAD_ALLOWED_EXTENSIONS = new Set(Object.keys(MIME_BY_EXTENSION));

/** O `accept` do `<input type="file">` de quem envia ao espaço. */
export const ACEITA_NO_ESPACO = [...UPLOAD_ALLOWED_EXTENSIONS].join(",");

/**
 * O tipo do arquivo pela extensão, que é o que o api-app valida. O navegador erra o
 * tipo: no Windows o CSV chega como `application/vnd.ms-excel`, e o MD chega vazio.
 * Extensão desconhecida fica com o tipo que o navegador deu.
 */
export function mimeDoArquivo(file: Pick<File, "name" | "type">): string {
  const ext = /\.[a-z0-9]+$/i.exec(file.name)?.[0]?.toLowerCase();
  return (ext && MIME_BY_EXTENSION[ext]) || file.type;
}
