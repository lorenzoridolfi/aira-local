/**
 * O squad aberto no compor vem SÓ do banco (spec `studio-compor-via-v3`):
 * CV3-01/02/03/06 sobre o hook real, com `apiFetch` dublado.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';

import { fichaParaStudio } from './squad-ficha-v3';
import { FICHA_SYNTHETIC_FOCUS_GROUP as FICHA } from './squad-ficha-v3.fixture';
import { recipeBySlug, squadBySlug, StudioProvider, useStudioStore } from './studio-store';
import { useSquadDoBanco } from './use-squad-do-banco';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  apiFetch,
}));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ accessToken: 'tok' }) }));

const envolver = ({ children }: { children: ReactNode }) => <StudioProvider>{children}</StudioProvider>;

function montar(slug: string | undefined) {
  return renderHook(
    ({ s }) => ({ doBanco: useSquadDoBanco(s), loja: useStudioStore() }),
    { wrapper: envolver, initialProps: { s: slug } },
  );
}

beforeEach(() => {
  apiFetch.mockReset();
});

describe('useSquadDoBanco', () => {
  it('squad só do banco: carrega, hidrata a loja e fica pronto (CV3-01)', async () => {
    apiFetch.mockResolvedValue(FICHA);
    const { result } = montar('synthetic-focus-group');
    expect(result.current.doBanco).toEqual({ estado: 'carregando' });
    await waitFor(() => expect(result.current.doBanco).toEqual({ estado: 'pronto' }));
    expect(apiFetch).toHaveBeenCalledWith('/squad/v1/squad/synthetic-focus-group', { token: 'tok' });
    const { state } = result.current.loja;
    const squad = squadBySlug(state, 'synthetic-focus-group');
    expect(squad?.orchestratorTitle).toBe('Facilitador');
    expect(recipeBySlug(state, squad!.recipeSlug)?.phases).toHaveLength(5);
  });

  it('o banco vence a fixture para o mesmo slug (CV3-02)', async () => {
    apiFetch.mockResolvedValue({ ...FICHA, slug: 'opportunity-committee', name: 'Comitê do banco' });
    const { result } = montar('opportunity-committee');
    await waitFor(() => expect(result.current.doBanco.estado).toBe('pronto'));
    const squad = squadBySlug(result.current.loja.state, 'opportunity-committee');
    expect(squad?.name).toBe('Comitê do banco');
    expect(squad?.recipeSlug).toBe('opportunity-committee-receita');
  });

  it('404 é "não encontrado" — mesmo com o slug na fixture, sem cair nela (CV3-02/03)', async () => {
    apiFetch.mockRejectedValue(new ApiError(404, "squad 'opportunity-committee' não encontrado"));
    const { result } = montar('opportunity-committee');
    await waitFor(() => expect(result.current.doBanco).toEqual({ estado: 'nao-encontrado' }));
  });

  it('outra falha é erro com a mensagem (CV3-03)', async () => {
    apiFetch.mockRejectedValue(new ApiError(500, 'HTTP 500'));
    const { result } = montar('synthetic-focus-group');
    await waitFor(() => expect(result.current.doBanco).toEqual({ estado: 'erro', mensagem: 'HTTP 500' }));
  });

  it('squad criado nesta aba abre pela loja, sem ir ao banco (CV3-06)', () => {
    const { result, rerender } = montar(undefined);
    expect(result.current.doBanco).toEqual({ estado: 'sem-slug' });
    const { squad, recipe } = fichaParaStudio({ ...FICHA, slug: 'squad-novo' });
    act(() => result.current.loja.dispatch({ type: 'squad/create', squad, recipe }));
    rerender({ s: 'squad-novo' });
    expect(result.current.doBanco).toEqual({ estado: 'local' });
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('squad gravado pelo Sugerir nesta aba fica pronto, sem GET — no slug novo e no provisório', () => {
    const r = montar(undefined);
    const { squad, recipe } = fichaParaStudio(FICHA);
    act(() => {
      r.result.current.loja.dispatch({ type: 'squad/create', squad: { ...squad, slug: 'squad-novo' }, recipe });
    });
    r.rerender({ s: 'squad-novo' });
    expect(r.result.current.doBanco).toEqual({ estado: 'local' });

    act(() => {
      r.result.current.loja.dispatch({
        type: 'squad/persisted',
        deSlug: 'squad-novo',
        deRecipeSlug: recipe.slug,
        squad: { ...squad, slug: 'comite-2027' },
        recipe,
        versao: '1@criado',
      });
    });
    expect(r.result.current.doBanco).toEqual({ estado: 'pronto' });
    r.rerender({ s: 'comite-2027' });
    expect(r.result.current.doBanco).toEqual({ estado: 'pronto' });
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('trocar de slug volta a carregar já no primeiro render', async () => {
    apiFetch.mockResolvedValueOnce(FICHA);
    const { result, rerender } = montar('synthetic-focus-group');
    await waitFor(() => expect(result.current.doBanco.estado).toBe('pronto'));
    apiFetch.mockReturnValueOnce(new Promise(() => {}));
    rerender({ s: 'decision-council' });
    expect(result.current.doBanco).toEqual({ estado: 'carregando' });
  });
});
