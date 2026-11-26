/**
 * A loja e a lista de processos do Studio vêm do banco (item 7.3, 31/10): a semente
 * da fixture é só dos testes, `GET /squad/v1/processes` hidrata a loja em lote, e um
 * squad já aberto na aba não é sobrescrito pela carga que chega depois.
 */
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fichaParaStudio, versaoDaFicha } from './squad-ficha-v3';
import { FICHA_SYNTHETIC_FOCUS_GROUP as FICHA } from './squad-ficha-v3.fixture';
import {
  StudioProvider,
  sementeDaLoja,
  squadBySlug,
  studioReducer,
  useStudioStore,
} from './studio-store';
import { PROCESSOS_DO_BANCO, useProcessosDoBanco } from './use-processos-do-banco';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  apiFetch,
}));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ accessToken: 'tok' }) }));
const papel = vi.hoisted(() => ({ gerencia: true }));
vi.mock('@/providers/app-role', () => ({ useCanManageSquad: () => papel.gerencia }));

const envolver = ({ children }: { children: ReactNode }) => <StudioProvider>{children}</StudioProvider>;
const OUTRA = { ...FICHA, slug: 'comite-do-banco', name: 'Comitê do banco' };

beforeEach(() => {
  apiFetch.mockReset();
  papel.gerencia = true;
});

describe('sementeDaLoja', () => {
  it('fora dos testes a loja nasce sem squad e sem processo', () => {
    const vazia = sementeDaLoja(false);
    expect(vazia.squads).toEqual([]);
    expect(vazia.recipes).toEqual([]);
  });

  it('nos testes a fixture continua semeando', () => {
    expect(sementeDaLoja(true).squads.length).toBeGreaterThan(0);
  });
});

describe('processos/loaded', () => {
  it('hidrata squad e receita de cada ficha, com a versão do banco', () => {
    const itens = [FICHA, OUTRA].map((f) => ({ ...fichaParaStudio(f), versao: versaoDaFicha(f) }));
    const estado = studioReducer(sementeDaLoja(false), { type: 'processos/loaded', itens });

    expect(estado.squads.map((s) => s.slug)).toEqual([FICHA.slug, 'comite-do-banco']);
    expect(estado.recipes).toHaveLength(2);
    expect(estado.versaoDoBancoPorSquad[FICHA.slug]).toBe(versaoDaFicha(FICHA));
  });

  it('não sobrescreve o squad que a aba já hidratou e pode estar editando', () => {
    const aberto = { ...fichaParaStudio(FICHA), versao: 'aberto' };
    let estado = studioReducer(sementeDaLoja(false), { type: 'squad/hydrate', ...aberto });
    estado = studioReducer(estado, {
      type: 'squad/update',
      squad: { ...aberto.squad, description: 'editado na aba' },
      savedAt: '2026-10-31T12:00:00Z',
    });

    const chegou = { ...fichaParaStudio(FICHA), versao: versaoDaFicha(FICHA) };
    const depois = studioReducer(estado, { type: 'processos/loaded', itens: [chegou] });

    expect(squadBySlug(depois, FICHA.slug)?.description).toBe('editado na aba');
    expect(depois.versaoDoBancoPorSquad[FICHA.slug]).toBe('aberto');
  });
});

describe('useProcessosDoBanco', () => {
  it('lê os processos do banco e hidrata a loja', async () => {
    apiFetch.mockResolvedValue([FICHA, OUTRA]);
    const { result } = renderHook(
      () => {
        useProcessosDoBanco();
        return useStudioStore();
      },
      { wrapper: envolver },
    );

    await waitFor(() => expect(squadBySlug(result.current.state, 'comite-do-banco')).toBeDefined());
    expect(apiFetch).toHaveBeenCalledWith(PROCESSOS_DO_BANCO, { token: 'tok' });
  });

  it('quem não gerencia squad não pede a rota (só mjv-admin a lê)', () => {
    papel.gerencia = false;
    renderHook(() => useProcessosDoBanco(), { wrapper: envolver });

    expect(apiFetch).not.toHaveBeenCalled();
  });
});
