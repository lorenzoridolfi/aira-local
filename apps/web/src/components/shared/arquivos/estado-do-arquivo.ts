import type { UploadedSource } from "@/features/workspaces/hooks/use-knowledge-uploads";

/** O estado de leitura do arquivo, nas palavras da antiga seção Anexos: o mesmo
    vocabulário na árvore, na barra do arquivo aberto e em quem mais listar documento. */
export function estadoDoArquivo(arquivo: Pick<UploadedSource, "indexingStatus">): {
  rotulo: string;
  tom: "neutro" | "andando" | "erro";
} {
  switch (arquivo.indexingStatus) {
    case "PENDING":
    case "PROCESSING":
      return { rotulo: "Lendo o arquivo…", tom: "andando" };
    case "FAILED":
      return { rotulo: "Não foi possível ler o arquivo", tom: "erro" };
    default:
      return { rotulo: "Pronto para consulta", tom: "neutro" };
  }
}
