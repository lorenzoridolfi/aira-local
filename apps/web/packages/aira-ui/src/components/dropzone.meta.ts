import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Dropzone",
    tags: ["upload", "drag-drop", "file", "input"],
    description: "Drop area para upload de arquivos via drag-and-drop — base para File Upload",
    pattern: "function",
    exports: ["Dropzone"],
    props: [
      { name: "onDrop", type: "(files: File[]) => void", description: "Callback ao soltar arquivos" },
      { name: "accept", type: "string", description: "MIME types aceitos (ex: 'image/*')" },
      { name: "multiple", type: "boolean", default: "false", description: "Permite múltiplos arquivos" },
      { name: "disabled", type: "boolean", default: "false", description: "Desabilita interação" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Dropzone\n  onDrop={(files) => console.log(files)}\n  accept="image/*"\n  multiple\n>\n  <p className="text-muted-foreground text-sm">Arraste imagens aqui ou clique para selecionar</p>\n</Dropzone>`,
      },
    ],
    accessibility: [
      "Renderiza wrapper com role='button' + aria-label='File upload'; <input type='file'> oculto interno.",
      "Click ou Enter abre seletor nativo; drag-and-drop adiciona arquivos.",
      "Visual feedback de drag-over; aria-busy quando processando.",
      "Forneça lista de arquivos selecionados após drop com remoção possível.",
    ],
    dos: [
      "Use accept para limitar MIME types; multiple para múltiplos arquivos.",
      "Sempre mostre lista de arquivos selecionados após onDrop.",
      "Combine com validação de tamanho/tipo antes de enviar.",
      "Mostre progress bar (Progress) durante upload real.",
    ],
    donts: [
      "Não remova fallback de click — drag-only quebra mobile e a11y de teclado.",
      "Não envie arquivos imediatamente em onDrop sem confirmação — usuário pode ter errado.",
      "Não force tamanho fixo; Dropzone deve crescer com conteúdo (lista de arquivos).",
    ],
};

export default meta;
