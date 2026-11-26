import type { KnowledgeDoc, KnowledgeFolder } from "@/features/knowledge/knowledge-nav";
import type { StudioDossier } from "./studio-types";
import { textoDaFonte } from "./studio-types";

/**
 * O seam entre o dossiê e a seção Dossiês (/canvas/library/dossiers).
 *
 * Por que existe: o dossiê e a "base de conhecimento" sempre foram a MESMA coisa — o
 * corpus até guarda os arquivos em `crew_data/library/knowledge/dossiers/`. O que havia
 * eram duas metades: a seção tinha a interface inteira (árvore, busca, detalhe, upload)
 * sobre dado mock, e o dossiê tinha o dado que o motor de fato lê (`inject.dossier`)
 * sobre nenhuma interface. Este adapter junta as duas: dossiê vira PASTA, slice vira
 * DOCUMENTO.
 *
 * ⚠ **O que entra aqui vem da ROTA, não mais da fixture** (`GET /squad/v1/dossiers`,
 * via `use-studio-dossiers`). Duas consequências que mudaram este arquivo:
 *
 * - `size` e `updatedAt` vêm do DADO. Antes `size` era recalculado do texto e
 *   `updatedAt` era `""` — e a ordenação "Mais recentes" da lista não ordenava nada.
 * - **Nem tudo aqui é read-only.** O que decide é a ORIGEM (`origin`), não o prefixo do
 *   id: `files` é material ingerido do repositório e a tela não o escreve; `panel` foi
 *   escrito no Estúdio e tem as nove rotas atrás. Ver `idsSomenteLeitura`.
 */

/** Prefixo dos ids desta seção.
 *
 * ⚠ É como o id é MONTADO, e não o que decide origem — os dois papéis eram o mesmo
 * enquanto tudo vinha do repositório. Todo dossiê da tela passa por aqui hoje,
 * inclusive o que o painel acabou de criar. Quem responde "isto é editável?" é
 * `idsSomenteLeitura`. */
export const CORPUS_PREFIX = "corpus:";

/** O id da pasta a partir do slug do dossiê. Exportado pelo mesmo motivo de
    `slugDaPasta`: o explorer precisa apontar para um dossiê que acabou de criar, e
    remontar `corpus:${slug}` lá espalharia a regra de construção do id. */
export function idDaPasta(slug: string): string {
  return `${CORPUS_PREFIX}${slug}`;
}

/** O slug do dossiê a partir do id da pasta — o inverso de `idDaPasta`.
 *
 * Exportado para o explorer não ter de saber como o id é montado: hoje é um prefixo,
 * e no dia em que deixar de ser, só este arquivo muda. */
export function slugDaPasta(folderId: string): string {
  return folderId.startsWith(CORPUS_PREFIX)
    ? folderId.slice(CORPUS_PREFIX.length)
    : folderId;
}

/* O id do documento usa `slice`, e não `filename`, porque é assim que o repertório do
   agente o remonta (`agent-repertoire.ts`, que faz `file.replace(/\.md$/i, "")`).
   Trocar para `filename` aqui quebraria o "Editar em Dossiês" da ficha do agente sem
   nenhum aviso — o vínculo simplesmente deixaria de casar. */
function idDoDoc(slug: string, slice: string): string {
  return `${idDaPasta(slug)}/${slice}`;
}

/**
 * Os ids (pasta E documento) que a tela não pode escrever.
 *
 * Substitui o antigo `isCorpusId(id)`, que respondia pelo prefixo. O prefixo deixou de
 * servir no dia em que o painel passou a criar dossiês: eles também nascem com
 * `corpus:`, e responder pelo prefixo travaria justamente o que a entrega veio
 * destravar.
 *
 * É um Set, e não um predicado `(id) => boolean`: a resposta depende da coleção
 * inteira, e um predicado que recebesse a coleção a cada linha da árvore refaria a
 * varredura por nó renderizado.
 */
export function idsSomenteLeitura(dossiers: StudioDossier[]): Set<string> {
  const ids = new Set<string>();
  for (const d of dossiers) {
    if (d.origin !== "files") continue;
    ids.add(idDaPasta(d.slug));
    for (const s of d.slices) ids.add(idDoDoc(d.slug, s.slice));
  }
  return ids;
}

/** O endereço que as rotas pedem, por id de documento.
 *
 * A tela conhece o documento pelo id (`corpus:<slug>/<slice>`); as rotas o endereçam
 * por `(slug, filename)`. Derivar o filename do id seria adivinhar — `slice` é o
 * TÍTULO, e `01-pix.md` não se recompõe de "Pix". */
export function enderecosDosDocs(
  dossiers: StudioDossier[],
): Map<string, { slug: string; filename: string }> {
  const mapa = new Map<string, { slug: string; filename: string }>();
  for (const d of dossiers) {
    for (const s of d.slices) {
      mapa.set(idDoDoc(d.slug, s.slice), { slug: d.slug, filename: s.filename });
    }
  }
  return mapa;
}

/** Uma pasta por dossiê, na raiz. Aninhar sob uma pasta "Dossiês" acrescentaria um
    nível que não existe no acervo — lá o dossiê JÁ é o agrupamento. */
export function dossierFolders(dossiers: StudioDossier[]): KnowledgeFolder[] {
  return dossiers.map((d) => ({
    id: idDaPasta(d.slug),
    label: d.name,
    parentId: null,
  }));
}

/**
 * Comentários HTML fora do texto. As slices ingeridas abrem com um bloco
 * `<!-- Audience: ... -->` — instrução de curadoria dirigida a quem ESCREVE o dossiê,
 * não a quem lê. O renderer de markdown os mostra como texto cru, e o leitor via um
 * parágrafo de metadado antes do primeiro título.
 *
 * ⚠ **Fica, mesmo agora que a tela grava.** Os comentários estão no `body` GRAVADO —
 * eles vieram do `.md` do repositório e o ingestor não os remove —, e a razão de
 * escondê-los na exibição não mudou. Some só na EXIBIÇÃO: o que o painel envia de volta
 * é o texto do editor, e quem nunca abriu a vista de código nunca mexe neles.
 */
export function semComentariosHtml(markdown: string): string {
  return (
    markdown
      .replace(/<!--[\s\S]*?-->/g, "")
      // Os buracos de 3+ quebras que o comentário removido deixa para trás.
      .replace(/(\r?\n){3,}/g, "\n\n")
      .trim()
  );
}

/**
 * Uma slice → um doc markdown.
 *
 * `content` fica `undefined` enquanto o corpo não chegou: a listagem do acervo não traz
 * `body` (27× mais bytes que o metadado) e quem o busca é `carregarCorpo`, quando o
 * documento abre. `undefined` é o que o `KnowledgeDocPanel` já entende como "sem texto
 * para mostrar" (`hasTextContent`) — string vazia ali significaria documento em branco,
 * que é outra coisa, e abriria o editor no lugar do preview.
 */
export function dossierDocs(dossiers: StudioDossier[]): KnowledgeDoc[] {
  return dossiers.flatMap((d) =>
    [...d.slices]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((s) => ({
        id: idDoDoc(d.slug, s.slice),
        name: s.slice,
        type: "md" as const,
        category: idDaPasta(d.slug),
        // A descrição escrita pelo curador vence; sem ela, a derivada das fontes.
        description:
          s.description?.trim() ||
          (s.sources.length
            ? `Fontes: ${s.sources.map(textoDaFonte).join(" · ")}`
            : `Fatia de ${d.name}`),
        tags: s.sources.map(textoDaFonte),
        size: s.size,
        updatedAt: s.updatedAt,
        content: s.body === undefined ? undefined : semComentariosHtml(s.body),
      })),
  );
}
