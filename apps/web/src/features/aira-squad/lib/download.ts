/**
 * Baixa um texto gerado no cliente como arquivo (blob + link temporário).
 *
 * ⚠ Há cópias locais do mesmo corpo em `CanvasView.tsx` e
 * `readout-print.tsx` (`baixarMarkdown`), anteriores a este arquivo. Quem mexer numa
 * delas passa a usar esta.
 */
export function baixarTexto(nome: string, conteudo: string, mime = "text/plain"): void {
  const blob = new Blob([conteudo], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}
