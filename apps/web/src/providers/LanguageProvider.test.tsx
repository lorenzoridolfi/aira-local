import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { LanguageProvider, useLanguage } from './LanguageProvider';

const wrapper = ({ children }: { children: ReactNode }) => (
  <LanguageProvider>{children}</LanguageProvider>
);

beforeEach(() => {
  localStorage.clear();
});

describe('LanguageProvider', () => {
  it('troca o idioma em chamadas sucessivas e persiste', () => {
    const { result } = renderHook(() => useLanguage(), { wrapper });

    expect(result.current.language).toBe('pt-BR');

    act(() => { result.current.setLanguage('en'); });
    expect(result.current.language).toBe('en');
    expect(localStorage.getItem('aira-language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    // 2ª troca com a referência já lida — pega closure obsoleta.
    act(() => { result.current.setLanguage('es'); });
    expect(result.current.language).toBe('es');
    expect(localStorage.getItem('aira-language')).toBe('es');
  });

  it('getLanguageLabel resolve o rótulo de cada idioma', () => {
    const { result } = renderHook(() => useLanguage(), { wrapper });
    expect(result.current.getLanguageLabel('pt-BR')).toBe('Português');
    expect(result.current.getLanguageLabel('es')).toBe('Español');
    expect(result.current.getLanguageLabel('en')).toBe('English');
  });
});
