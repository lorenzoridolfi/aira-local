import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider, useTheme } from './ThemeProvider';

const wrapper = ({ children }: { children: ReactNode }) => (
  <ThemeProvider>{children}</ThemeProvider>
);

describe('ThemeProvider', () => {
  it('alterna o tema em toggles sucessivos (pega closure obsoleta)', () => {
    const { result } = renderHook(() => useTheme(), { wrapper });

    expect(result.current.isDarkMode).toBe(false);

    act(() => { result.current.toggleTheme(); });
    expect(result.current.isDarkMode).toBe(true);

    // 2º toggle usando a MESMA referência já lida: se `toggleTheme` fechar
    // sobre `isDarkMode` velho, este passo não volta pra false.
    act(() => { result.current.toggleTheme(); });
    expect(result.current.isDarkMode).toBe(false);
  });

  it('reflete o tema na classe do <html>', () => {
    const { result } = renderHook(() => useTheme(), { wrapper });
    expect(document.documentElement.classList.contains('light')).toBe(true);

    act(() => { result.current.toggleTheme(); });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
  });
});
