/**
 * "Criar squad" NÃO vai ao backend (usuário, 07/10; spec
 * `studio-criar-squad-persiste-no-sugerir`): cria na loja com slug provisório e abre
 * o Workflows. Quem grava é o `Sugerir squad` (`persistirSquadNovo`).
 */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { aplicarElo } from '../compose/sections/objective-chain';
import { recipeBySlug, squadBySlug, StudioProvider, useStudioStore } from './studio-store';
import { useCreateSquad } from './use-create-squad';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  apiFetch,
}));
const currentTenantId = vi.hoisted(() => ({ valor: null as string | null }));
vi.mock('@/providers/TenantProvider', () => ({
  useTenant: () => ({ currentTenantId: currentTenantId.valor }),
}));

const envolver = ({ children }: { children: ReactNode }) => (
  <StudioProvider>
    <MemoryRouter initialEntries={['/canvas/studio/squads']}>{children}</MemoryRouter>
  </StudioProvider>
);

function montar() {
  return renderHook(
    () => ({ criar: useCreateSquad(), loja: useStudioStore(), local: useLocation() }),
    { wrapper: envolver },
  );
}

const novosNaLoja = (r: ReturnType<typeof montar>) =>
  r.result.current.loja.state.squads.filter((s) => s.slug.startsWith('squad-novo')).map((s) => s.slug);

beforeEach(() => {
  apiFetch.mockReset();
  currentTenantId.valor = null;
});

describe('useCreateSquad', () => {
  it('cria na loja e abre o Workflows SEM requisitar o backend', () => {
    const sucesso = vi.spyOn(toast, 'success');
    const r = montar();

    let criou = false;
    act(() => {
      criou = r.result.current.criar.criar();
    });

    expect(criou).toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
    const squad = squadBySlug(r.result.current.loja.state, 'squad-novo');
    expect(squad?.name).toBe('');
    expect(squad?.recipeSlug).toBe('squad-novo-receita');
    expect(recipeBySlug(r.result.current.loja.state, 'squad-novo-receita')).toBeDefined();
    // Nasceu nesta aba: não é squad "do banco".
    expect(r.result.current.loja.state.versaoDoBancoPorSquad).not.toHaveProperty('squad-novo');
    expect(r.result.current.local.pathname).toBe('/canvas/studio/squads/squad-novo/workflow');
    expect(sucesso).toHaveBeenCalledWith('Squad em branco criado', undefined);
  });

  it('a decisão do diálogo entra como elo decision e context_strategic', () => {
    const r = montar();

    act(() => {
      r.result.current.criar.criar('  Abrir loja em Recife?  ');
    });

    const esperado = aplicarElo({}, 'decision', 'Abrir loja em Recife?');
    const squad = squadBySlug(r.result.current.loja.state, 'squad-novo');
    expect(squad?.objectiveChain?.decision).toBe('Abrir loja em Recife?');
    expect(squad?.contextStrategic).toBe(esperado.contextStrategic);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('o slug provisório é livre na loja: o segundo squad é squad-novo-2', () => {
    const r = montar();

    act(() => {
      r.result.current.criar.criar('a');
    });
    act(() => {
      r.result.current.criar.criar('b');
    });

    expect(novosNaLoja(r)).toEqual(['squad-novo', 'squad-novo-2']);
    expect(r.result.current.local.pathname).toBe('/canvas/studio/squads/squad-novo-2/workflow');
  });

  it('o slug provisório pula os squads arquivados e excluídos', () => {
    const r = montar();

    /* `squad-novo` arquivado no banco: o compor manda o slug arquivado para a lista,
       e o squad novo abriria e voltaria na mesma hora. */
    act(() => {
      r.result.current.loja.dispatch({
        type: 'arquivados/loaded',
        arquivados: [
          { slug: 'squad-novo', name: 'x', description: '', archivedAt: '2026-10-01', noBanco: true },
        ],
      });
    });
    act(() => {
      r.result.current.criar.criar('a');
    });

    expect(novosNaLoja(r)).toEqual(['squad-novo-2']);
    expect(r.result.current.local.pathname).toBe('/canvas/studio/squads/squad-novo-2/workflow');
  });

  it('com um cliente escolhido, o squad nasce dele', () => {
    currentTenantId.valor = 'tenant-itau';
    const r = montar();

    act(() => {
      r.result.current.criar.criar('x');
    });

    expect(squadBySlug(r.result.current.loja.state, 'squad-novo')?.audience).toEqual({
      tenantIds: ['tenant-itau'],
      allClients: false,
    });
  });

  /* 22/10: o seletor do Studio não muda o cliente da sidebar (15/10), e o squad nascia do
     cliente da sidebar — Interno, com o UAT escolhido no Studio. */
  it('o cliente do seletor do Studio vence o da sidebar; null nasce Interno', () => {
    currentTenantId.valor = 'tenant-itau';
    const r = montar();

    act(() => {
      r.result.current.criar.criar('x', { tenantId: 'tenant-uat' });
    });
    expect(squadBySlug(r.result.current.loja.state, 'squad-novo')?.audience).toEqual({
      tenantIds: ['tenant-uat'],
      allClients: false,
    });

    act(() => {
      r.result.current.criar.criar('y', { tenantId: null });
    });
    expect(squadBySlug(r.result.current.loja.state, 'squad-novo-2')?.audience).toBeUndefined();
  });
});
