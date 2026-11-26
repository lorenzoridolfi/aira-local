import { toast } from "sonner";

/**
 * Baixar arquivo, num módulo só. Até 23/10 eram três: `baixarDocumento` (espaço, pela URL
 * assinada), `baixarTexto` (estúdio, de um texto gerado na tela) e `downloadDoc`
 * (dossiês do acervo), cada um com a própria âncora temporária. Aqui a âncora é uma, e
 * os outros três são casos dela.
 *
 * Fora daqui, de propósito: `baixarMarkdown` (`readout-print.tsx`), que monta o markdown
 * do entregável antes de baixar, e o `.zip` da sessão, que vem com a fase 3 da spec
 * `2026-10-23-arquivos`.
 */

/** Uma âncora temporária com `download`: é como o navegador salva sem sair da página. */
export function baixarLink(nome: string, href: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function baixarBlob(nome: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  try {
    baixarLink(nome, url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Um texto gerado na tela vira arquivo. */
export function baixarTexto(nome: string, conteudo: string, mime = "text/plain"): void {
  baixarBlob(nome, new Blob([conteudo], { type: `${mime};charset=utf-8` }));
}

/** Busca a URL e salva com o nome dado. `false` quando a resposta não vem ou não é ok. */
export async function baixarPelaUrl(nome: string, url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    baixarBlob(nome, await res.blob());
    return true;
  } catch {
    return false;
  }
}

/**
 * Baixa um documento do espaço pela URL assinada, com o nome que ele tem na tela, e avisa
 * pelo toast. `avisar: false` é para quem baixa vários e conta os que deram certo.
 */
export async function baixarDocumento(
  doc: { title: string; signedUrl?: string },
  { avisar = true }: { avisar?: boolean } = {},
): Promise<boolean> {
  const baixou = doc.signedUrl ? await baixarPelaUrl(doc.title, doc.signedUrl) : false;
  if (avisar) {
    if (baixou) toast.success("Download iniciado");
    else toast.error("Erro ao baixar arquivo");
  }
  return baixou;
}
