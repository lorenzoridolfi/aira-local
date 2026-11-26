/**
 * A estante do Squad Studio lida da v3 — `GET /squad/v1/squads`, o acervo
 * compartilhado do `ai_crew` (spec `studio-estante-via-v3`, 25/09).
 *
 * A v3 decide QUAIS squads aparecem e com que nome, descrição e situação. O
 * resumo dela não traz elenco nem processo (`members_count` só), então o card
 * se completa pelo `StudioStore` quando o slug existe lá (D-1): buscar a ficha
 * de cada squad seriam N requisições por abertura da estante só para avatares,
 * e o compor ainda lê a loja de qualquer jeito.
 *
 * Squads criados ou duplicados NESTA sessão vivem só na loja (a escrita do
 * Estúdio ainda não passa pela v3) e entram na estante junto (EV3-05). "Local"
 * = slug na loja e fora da fixture (D-2), não `origin: panel`, que a cópia pode
 * herdar.
 *
 * Sem fallback para a fixture em erro (EV3-06): mesma regra D3 do
 * `SquadCatalogProvider` — a tela mostra o erro, não um acervo que não é o do
 * banco.
 */

import { useMemo } from 'react';

import useFetch from '@/hooks/use-fetch';

import { semArquivados, useStudioStore } from './studio-store';
import { loadStudioCorpus } from './studio-fixture';
import type { StudioSquad } from './studio-types';
import { filterStudioSquads, type ShelfFilters } from './use-studio-squads';

export const V3_SQUADS_PATH = '/squad/v1/squads';

/** `SquadResumo` de `api-ai-squad/src/v3/schemas.py`. */
export interface SquadResumoV3 {
  slug: string;
  name: string;
  description: string | null;
  version: number;
  /** A versão vigente: `draft` | `published`. */
  status: string;
  updated_at: string;
  /** Procedência: `squads` | `squads-inprogress` | `recipe-template` | `panel`. */
  origin: string;
  members_count: number;
}

/** O squad que só a v3 conhece: identidade e situação, sem elenco nem processo. */
function squadDoResumo(resumo: SquadResumoV3): StudioSquad {
  return {
    slug: resumo.slug,
    name: resumo.name,
    recipeSlug: '',
    description: resumo.description ?? '',
    language: 'pt-BR',
    orchestratorTitle: '',
    lifecycle: resumo.status === 'published' ? 'published' : 'draft',
    origin: resumo.origin === 'panel' ? 'panel' : 'git',
    synthesizerAgent: null,
    qualityGate: {
      enabled: null,
      rubric: null,
      grounding: null,
      judgeModel: null,
      samples: null,
    },
    context: '',
    posture: [],
    rationale: {},
    members: [],
  };
}

/**
 * Função PURA: a lista da v3, completada pela loja, mais os locais da sessão.
 * Exportada para o teste exercitar as combinações sem montar componente.
 */
export function mesclarEstanteV3(
  resumos: readonly SquadResumoV3[],
  daLoja: readonly StudioSquad[],
  slugsDaFixture: ReadonlySet<string>
): StudioSquad[] {
  const lojaPorSlug = new Map(daLoja.map((s) => [s.slug, s]));
  const doBanco = resumos.map((resumo) => {
    const daSessao = lojaPorSlug.get(resumo.slug);
    if (!daSessao) return squadDoResumo(resumo);
    // Elenco e processo da loja; identidade e situação, do banco.
    return {
      ...daSessao,
      name: resumo.name,
      description: resumo.description ?? daSessao.description,
      lifecycle: resumo.status === 'published' ? ('published' as const) : ('draft' as const),
    };
  });
  const noBanco = new Set(resumos.map((r) => r.slug));
  const locais = daLoja.filter((s) => !slugsDaFixture.has(s.slug) && !noBanco.has(s.slug));
  return [...doBanco, ...locais];
}

export interface EstanteV3 {
  squads: StudioSquad[];
  loading: boolean;
  error: string | null;
}

const NENHUM: SquadResumoV3[] = [];
const asResumos = (res: SquadResumoV3[]) => res;

/** A estante pela v3. `ativo=false` não dispara a leitura (a Biblioteca). */
export function useStudioSquadsV3(filters: ShelfFilters, ativo: boolean): EstanteV3 {
  const { state } = useStudioStore();
  /* A revisão do arquivo relê o banco a cada arquivar, restaurar e excluir: um restaurado
     volta e um excluído sai, mesmo quando a lista foi lida antes do gesto. */
  const res = useFetch<SquadResumoV3[], SquadResumoV3[]>(
    ativo ? V3_SQUADS_PATH : null,
    asResumos,
    state.revisaoDoArquivo
  );
  const resumos = res.data ?? NENHUM;
  const { arquivados, squadsExcluidos } = state;
  const squads = useMemo(() => {
    const slugsDaFixture = new Set(loadStudioCorpus().squads.map((s) => s.slug));
    /* Os arquivados e excluídos saem já, antes de a releitura chegar. */
    return filterStudioSquads(
      semArquivados(mesclarEstanteV3(resumos, state.squads, slugsDaFixture), {
        arquivados,
        squadsExcluidos,
      }),
      filters
    ).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [resumos, state.squads, arquivados, squadsExcluidos, filters]);
  return { squads, loading: res.loading, error: res.error };
}
