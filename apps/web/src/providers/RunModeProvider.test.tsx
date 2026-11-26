import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { RunModeProvider, useRunMode } from './RunModeProvider';

const wrapper = ({ children }: { children: ReactNode }) => (
  <RunModeProvider>{children}</RunModeProvider>
);

/* Este arquivo lê o `@/lib/env` real, onde `RUN_MODE_TOGGLE_ENABLED` está
   desligada (V1, 16/10). O `initialAuto` com a chave ligada está provado em
   `CanvasView.test.tsx` ("modo automático (contexto) → sessão criada com
   hitl:false"), que mocka a chave como ligada. */
describe('RunModeProvider', () => {
  it('propaga a troca de modo em chamadas sucessivas', () => {
    const { result } = renderHook(() => useRunMode(), { wrapper });

    expect(result.current.auto).toBe(false);

    act(() => { result.current.setAuto(true); });
    expect(result.current.auto).toBe(true);

    act(() => { result.current.setAuto(false); });
    expect(result.current.auto).toBe(false);
  });

  it('sem o seletor na tela, ignora initialAuto: a sessão nasce em Manual', () => {
    const { result } = renderHook(() => useRunMode(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <RunModeProvider initialAuto>{children}</RunModeProvider>
      ),
    });
    expect(result.current.auto).toBe(false);
  });
});
