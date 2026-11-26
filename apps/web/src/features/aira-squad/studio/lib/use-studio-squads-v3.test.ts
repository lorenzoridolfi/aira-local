/**
 * A estante do Studio pela v3 (spec `studio-estante-via-v3`): o mapeamento do
 * resumo como função pura (EV3-03/04/05) e a ligação do hook com a leitura
 * (EV3-01/06, e o `ativo=false` da biblioteca).
 */

import { createElement, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

import { apiFetch } from '@/lib/api';

import { loadStudioCorpus } from './studio-fixture';
import { StudioProvider } from './studio-store';
import type { StudioSquad } from './studio-types';
import { EMPTY_SHELF_FILTERS } from './use-studio-squads';
import {
  mesclarEstanteV3,
  useStudioSquadsV3,
  V3_SQUADS_PATH,
  type SquadResumoV3,
} from './use-studio-squads-v3';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

const apiFetchMock = vi.mocked(apiFetch);

function resumo(parcial: Partial<SquadResumoV3> & Pick<SquadResumoV3, 'slug'>): SquadResumoV3 {
  return {
    name: parcial.slug,
    description: null,
    version: 1,
    status: 'published',
    updated_at: '2026-09-25T10:00:00Z',
    origin: 'squads',
    members_count: 0,
    ...parcial,
  };
}

function squad(parcial: Partial<StudioSquad> & Pick<StudioSquad, 'slug'>): StudioSquad {
  return {
    name: parcial.slug,
    recipeSlug: 'receita-a',
    description: 'da loja',
    language: 'pt-BR',
    orchestratorTitle: 'Orquestrador',
    lifecycle: 'published',
    origin: 'git',
    synthesizerAgent: null,
    qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
    context: '',
    posture: [],
    rationale: {},
    members: [{ role: 'r', agentSlug: 'ana', dossierSlug: null, ordinal: 0 }],
    ...parcial,
  };
}

describe('mesclarEstanteV3', () => {
  const fixture = new Set(['da-fixture', 'fora-do-banco']);

  it('EV3-03: squad só da v3 vira card com nome, descrição e situação do resumo, sem elenco', () => {
    const [s] = mesclarEstanteV3(
      [
        resumo({
          slug: 'novo',
          name: 'Novo',
          description: 'do banco',
          status: 'draft',
          origin: 'panel',
        }),
      ],
      [],
      fixture
    );
    expect(s).toMatchObject({
      slug: 'novo',
      name: 'Novo',
      description: 'do banco',
      lifecycle: 'draft',
      origin: 'panel',
      recipeSlug: '',
      members: [],
    });
  });

  it('EV3-03: status desconhecido não vira Ativo; origem que não é panel é git', () => {
    const [s] = mesclarEstanteV3(
      [resumo({ slug: 'x', status: 'archived', origin: 'squads-inprogress' })],
      [],
      fixture
    );
    expect(s.lifecycle).toBe('draft');
    expect(s.origin).toBe('git');
  });

  it('EV3-04: slug que está na loja leva elenco e processo dela, e identidade e situação do banco', () => {
    const [s] = mesclarEstanteV3(
      [resumo({ slug: 'da-fixture', name: 'Nome do banco', description: null, status: 'draft' })],
      [squad({ slug: 'da-fixture', name: 'Nome da loja', lifecycle: 'published' })],
      fixture
    );
    expect(s.name).toBe('Nome do banco');
    expect(s.lifecycle).toBe('draft');
    // Descrição nula no banco não apaga a da loja.
    expect(s.description).toBe('da loja');
    expect(s.recipeSlug).toBe('receita-a');
    expect(s.members.map((m) => m.agentSlug)).toEqual(['ana']);
  });

  it('EV3-05: squad criado na sessão (na loja, fora da fixture e do banco) entra; o da fixture que o banco não tem, não', () => {
    const slugs = mesclarEstanteV3(
      [resumo({ slug: 'da-fixture' })],
      [
        squad({ slug: 'da-fixture' }),
        squad({ slug: 'fora-do-banco' }),
        squad({ slug: 'criado-agora', origin: 'panel' }),
      ],
      fixture
    ).map((s) => s.slug);
    expect(slugs).toEqual(['da-fixture', 'criado-agora']);
  });

  it('EV3-05: o local que o banco já conhece não aparece duas vezes', () => {
    const slugs = mesclarEstanteV3(
      [resumo({ slug: 'criado-agora' })],
      [squad({ slug: 'criado-agora' })],
      fixture
    ).map((s) => s.slug);
    expect(slugs).toEqual(['criado-agora']);
  });
});

describe('useStudioSquadsV3', () => {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(StudioProvider, null, children);

  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('EV3-01: lê /squad/v1/squads e devolve a lista filtrada e ordenada por nome', async () => {
    const daFixture = loadStudioCorpus().squads[0];
    apiFetchMock.mockResolvedValue([
      resumo({ slug: 'zz-so-no-banco', name: 'Zeta' }),
      resumo({ slug: daFixture.slug, name: 'Alfa', status: 'draft' }),
    ] as never);

    const { result } = renderHook(
      () => useStudioSquadsV3({ ...EMPTY_SHELF_FILTERS, lifecycle: 'draft' }, true),
      { wrapper }
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).toHaveBeenCalledWith(V3_SQUADS_PATH, expect.anything());
    expect(result.current.error).toBeNull();
    // A aba Rascunhos: o "Zeta" publicado sai; o da fixture, rascunho no banco, fica.
    expect(result.current.squads.map((s) => s.name)).toEqual(['Alfa']);
    expect(result.current.squads[0].members).toEqual(daFixture.members);
  });

  it('EV3-06: erro da v3 chega como erro, com a lista vazia — sem a fixture', async () => {
    apiFetchMock.mockRejectedValue(new Error('HTTP 500'));

    const { result } = renderHook(() => useStudioSquadsV3(EMPTY_SHELF_FILTERS, true), { wrapper });

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.squads).toEqual([]);
  });

  it('EV3-07: inativo (a biblioteca) não pede nada', () => {
    const { result } = renderHook(() => useStudioSquadsV3(EMPTY_SHELF_FILTERS, false), { wrapper });

    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });
});
