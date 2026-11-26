/**
 * O repertório do agente EM EDIÇÃO, como árvore de checkboxes na coluna (22/10).
 *
 * Até 22/10 a ficha editava os métodos em quadradinhos com X e um "Adicionar
 * método", e os dossiês não se editavam em lugar nenhum. Agora, com a ficha em
 * edição, as pastas Métodos e Dossiês da coluna listam o CATÁLOGO, com o que o
 * agente usa já marcado, e cada uma desce um nível:
 *
 *   - **método → modos**: o vínculo guarda em que modos o agente usa o método
 *     (`StudioMethodBinding.modes`). Método com dois modos ou mais é pasta; com
 *     um ou nenhum é folha, porque uma pasta de um filho só é um clique a mais.
 *   - **dossiê → documentos**: o vínculo não é com o dossiê inteiro, é com os
 *     documentos que o agente pode abrir (`StudioDossierBinding.files`).
 *
 * A seleção do `ArtifactTree` é um conjunto de ids de FOLHA, e o rascunho é a
 * fonte da verdade: `marcadosDoRascunho` desenha a árvore a partir dele e
 * `comMarcados` devolve o rascunho com a nova marcação. Só o que a pessoa mexeu
 * é recalculado: o método ou o dossiê cuja marcação não mudou guarda o vínculo
 * como estava, inclusive modo ou documento que o catálogo não conhece.
 */
import type { TreeNode } from "@aira/ui/patterns/artifact-tree";
import { emOrdemDeModo, rotuloDoModo } from "./modos-de-metodo";

/** Um método como a coluna em edição precisa dele. */
export interface MetodoDoCatalogo {
  slug: string;
  name: string;
  /** Os modos do card. Ausente ou vazio = o método não desce. */
  modes?: readonly string[];
}

/** Um dossiê como a coluna em edição precisa dele: os documentos, na ordem. */
export interface DossieDoCatalogo {
  slug: string;
  name: string;
  slices: readonly { slice: string; filename: string; ordinal: number }[];
}

/** Vínculo agente → dossiê: os arquivos dos documentos que ele pode abrir. */
export interface VinculoDeDossie {
  dossierSlug: string;
  files: string[];
}

/** O pedaço do rascunho que a árvore lê e escreve. */
export interface RepertorioDoRascunho {
  methodSlugs: string[];
  methodModes?: Record<string, string[]>;
  dossiers?: VinculoDeDossie[];
}

export const GRUPO_METODOS = "edicao:metodos";
export const GRUPO_DOSSIES = "edicao:dossies";
export const METODO = (slug: string) => `${GRUPO_METODOS}/${slug}`;
export const MODO = (slug: string, modo: string) => `${METODO(slug)}/modo:${modo}`;
export const DOSSIE = (slug: string) => `${GRUPO_DOSSIES}/${slug}`;
export const DOCUMENTO = (slug: string, arquivo: string) => `${DOSSIE(slug)}/doc:${arquivo}`;

/** Os modos que viram linhas debaixo do método. Um só não desce. */
function modosQueDescem(metodo: MetodoDoCatalogo | undefined): string[] {
  const modos = metodo?.modes ?? [];
  return modos.length >= 2 ? emOrdemDeModo(modos) : [];
}

const slicesEmOrdem = (d: DossieDoCatalogo) => [...d.slices].sort((a, b) => a.ordinal - b.ordinal);

/** O catálogo de métodos em ordem de nome, mais o que o rascunho usa e o
    catálogo não conhece (um vínculo pendurado ainda se desmarca). */
function metodosDaArvore(
  catalogo: readonly MetodoDoCatalogo[],
  rascunho: RepertorioDoRascunho,
): MetodoDoCatalogo[] {
  const conhecidos = new Set(catalogo.map((m) => m.slug));
  const soltos = rascunho.methodSlugs
    .filter((slug) => !conhecidos.has(slug))
    .map((slug) => ({ slug, name: slug }));
  return [
    ...[...catalogo].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    ...soltos,
  ];
}

/** Os nós de Métodos (método → modos). Os ícones vêm de quem monta a coluna. */
export function nosDeMetodos(
  catalogo: readonly MetodoDoCatalogo[],
  rascunho: RepertorioDoRascunho,
): TreeNode[] {
  return metodosDaArvore(catalogo, rascunho).map((metodo) => {
    const modos = modosQueDescem(metodo);
    return {
      id: METODO(metodo.slug),
      name: metodo.name,
      kind: modos.length > 0 ? ("folder" as const) : ("file" as const),
      ...(modos.length > 0
        ? {
            children: modos.map((modo) => ({
              id: MODO(metodo.slug, modo),
              name: rotuloDoModo(modo),
              kind: "file" as const,
            })),
          }
        : {}),
    };
  });
}

/** Os nós de Dossiês (dossiê → documentos). Dossiê sem documento não entra:
    não há o que o agente abra nele. */
export function nosDeDossies(catalogo: readonly DossieDoCatalogo[]): TreeNode[] {
  return [...catalogo]
    .filter((d) => d.slices.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    .map((dossie) => ({
      id: DOSSIE(dossie.slug),
      name: dossie.name,
      kind: "folder" as const,
      children: slicesEmOrdem(dossie).map((s) => ({
        id: DOCUMENTO(dossie.slug, s.filename),
        name: s.slice,
        kind: "file" as const,
      })),
    }));
}

/** As folhas de UM método marcadas pelo rascunho. Vínculo cujos modos não
    batem com nenhum do card marca todos: o método está no repertório, e a
    árvore desmarcada diria que não. */
function folhasDoMetodo(
  slug: string,
  metodo: MetodoDoCatalogo | undefined,
  rascunho: RepertorioDoRascunho,
): string[] {
  if (!rascunho.methodSlugs.includes(slug)) return [];
  const modos = modosQueDescem(metodo);
  if (modos.length === 0) return [METODO(slug)];
  const doVinculo = rascunho.methodModes?.[slug];
  const escolhidos = doVinculo ? modos.filter((m) => doVinculo.includes(m)) : modos;
  return (escolhidos.length > 0 ? escolhidos : modos).map((m) => MODO(slug, m));
}

function folhasDoDossie(dossie: DossieDoCatalogo, rascunho: RepertorioDoRascunho): string[] {
  const vinculo = rascunho.dossiers?.find((v) => v.dossierSlug === dossie.slug);
  if (!vinculo) return [];
  return dossie.slices
    .filter((s) => vinculo.files.includes(s.filename))
    .map((s) => DOCUMENTO(dossie.slug, s.filename));
}

/** O conjunto de folhas marcadas que o rascunho desenha. */
export function marcadosDoRascunho(
  rascunho: RepertorioDoRascunho,
  metodos: readonly MetodoDoCatalogo[],
  dossies: readonly DossieDoCatalogo[],
): Set<string> {
  const porSlug = new Map(metodos.map((m) => [m.slug, m]));
  return new Set([
    ...rascunho.methodSlugs.flatMap((slug) => folhasDoMetodo(slug, porSlug.get(slug), rascunho)),
    ...dossies.flatMap((d) => folhasDoDossie(d, rascunho)),
  ]);
}

const mesmas = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** O rascunho com a marcação nova da árvore. */
export function comMarcados<R extends RepertorioDoRascunho>(
  rascunho: R,
  metodos: readonly MetodoDoCatalogo[],
  dossies: readonly DossieDoCatalogo[],
  marcados: ReadonlySet<string>,
): R {
  /* ── Métodos: a ordem do repertório se mantém, e o que entra vai no fim. ── */
  const methodModes: Record<string, string[]> = { ...(rascunho.methodModes ?? {}) };
  const ficam: string[] = [];
  const entram: string[] = [];
  for (const metodo of metodosDaArvore(metodos, rascunho)) {
    const antes = folhasDoMetodo(metodo.slug, metodo, rascunho);
    const modos = modosQueDescem(metodo);
    const depois = modos.length > 0
      ? modos.filter((m) => marcados.has(MODO(metodo.slug, m))).map((m) => MODO(metodo.slug, m))
      : marcados.has(METODO(metodo.slug)) ? [METODO(metodo.slug)] : [];
    if (depois.length === 0) {
      delete methodModes[metodo.slug];
      continue;
    }
    (rascunho.methodSlugs.includes(metodo.slug) ? ficam : entram).push(metodo.slug);
    if (modos.length > 0 && !mesmas(antes, depois)) {
      methodModes[metodo.slug] = modos.filter((m) => marcados.has(MODO(metodo.slug, m)));
    }
  }
  const methodSlugs = [
    ...rascunho.methodSlugs.filter((slug) => ficam.includes(slug)),
    ...entram,
  ];

  /* ── Dossiês: idem, e o vínculo de dossiê fora do catálogo fica como está. ── */
  const vinculos = rascunho.dossiers ?? [];
  const novos = new Map<string, VinculoDeDossie | null>();
  for (const dossie of dossies) {
    const antes = folhasDoDossie(dossie, rascunho);
    const depois = slicesEmOrdem(dossie).filter((s) =>
      marcados.has(DOCUMENTO(dossie.slug, s.filename)),
    );
    if (mesmas(antes, depois.map((s) => DOCUMENTO(dossie.slug, s.filename)))) continue;
    novos.set(
      dossie.slug,
      depois.length > 0 ? { dossierSlug: dossie.slug, files: depois.map((s) => s.filename) } : null,
    );
  }
  const dossiers = [
    ...vinculos.flatMap((v) => {
      if (!novos.has(v.dossierSlug)) return [v];
      const novo = novos.get(v.dossierSlug);
      return novo ? [novo] : [];
    }),
    ...[...novos.values()].filter(
      (v): v is VinculoDeDossie => v !== null && !vinculos.some((x) => x.dossierSlug === v.dossierSlug),
    ),
  ];

  return {
    ...rascunho,
    methodSlugs,
    methodModes,
    ...(rascunho.dossiers || dossiers.length > 0 ? { dossiers } : {}),
  };
}

/** As pastas no caminho de alguma folha marcada: o que a coluna abre ao entrar
    em edição. Pasta sem marca nenhuma dentro fica fechada. */
export function abertosDoRascunho(
  rascunho: RepertorioDoRascunho,
  metodos: readonly MetodoDoCatalogo[],
  dossies: readonly DossieDoCatalogo[],
): Set<string> {
  const marcados = marcadosDoRascunho(rascunho, metodos, dossies);
  const abertos = new Set<string>();
  const visitar = (nos: TreeNode[], caminho: string[]) => {
    for (const no of nos) {
      if (no.children?.length) visitar(no.children, [...caminho, no.id]);
      else if (marcados.has(no.id)) caminho.forEach((id) => abertos.add(id));
    }
  };
  visitar(nosDeMetodos(metodos, rascunho), [GRUPO_METODOS]);
  visitar(nosDeDossies(dossies), [GRUPO_DOSSIES]);
  return abertos;
}

/** Quantos métodos e quantos documentos o rascunho usa: a contagem das pastas. */
export function contagemDoRepertorio(rascunho: RepertorioDoRascunho): {
  metodos: number;
  documentos: number;
} {
  return {
    metodos: rascunho.methodSlugs.length,
    documentos: (rascunho.dossiers ?? []).reduce((n, v) => n + v.files.length, 0),
  };
}
