/**
 * Baixa o PDF de uma pesquisa a partir da lista, sem abrir o resultado. Monta o
 * mesmo `ResearchPDFContext` que a /quali/:id/research monta para o "Baixar" do
 * cabeçalho, com o que o card não tem: o resultado (`/resultados`) e o detalhe
 * (nome, objetivo e grupo).
 */

import {
  exportResearchDashboardPDF,
  exportResearchFullPDF,
  exportResearchResponsesPDF,
  exportResearchSintesePDF,
  type ResearchPDFContext,
} from "@/lib/export-research-pdf";
import { fetchEntrevista, fetchResultados, mapResultados } from "../services/entrevistas-api";
import { entrevistaPersonaToProfile } from "./entrevista-persona";

export type PdfDaPesquisa = "tudo" | "sintese" | "amostra" | "respostas";

/** As opções na ordem e com os nomes do "Baixar" do cabeçalho do resultado. */
export const OPCOES_DE_PDF: { tipo: PdfDaPesquisa; rotulo: string }[] = [
  { tipo: "tudo", rotulo: "Baixar tudo" },
  { tipo: "sintese", rotulo: "Síntese" },
  { tipo: "amostra", rotulo: "Dados da amostra" },
  { tipo: "respostas", rotulo: "Respostas individuais" },
];

const EXPORTADORES: Record<PdfDaPesquisa, (ctx: ResearchPDFContext) => void> = {
  tudo: exportResearchFullPDF,
  sintese: exportResearchSintesePDF,
  amostra: exportResearchDashboardPDF,
  respostas: exportResearchResponsesPDF,
};

/** Pesquisa ainda sem resposta: não há o que imprimir, e quem chama avisa. */
export class PesquisaSemResultado extends Error {}

export async function baixarPesquisa(
  id: string,
  tipo: PdfDaPesquisa,
  token: string | null,
  customerId?: string | null,
): Promise<void> {
  const [detalhe, resultados] = await Promise.all([
    fetchEntrevista(id, token, customerId),
    fetchResultados(id, token, customerId),
  ]);
  const data = mapResultados(resultados);
  if ((data.stats?.respostas ?? 0) === 0 || (data.personas?.length ?? 0) === 0) {
    throw new PesquisaSemResultado();
  }
  EXPORTADORES[tipo]({
    data,
    users: data.personas.map(entrevistaPersonaToProfile),
    reviewName: detalhe.nome,
    objetivo: detalhe.objetivo ?? undefined,
    // Uma entrevista é um grupo só, como na página do resultado.
    groups: [{ id: "entrevista", label: detalhe.grupo ?? detalhe.nome }],
  });
}
