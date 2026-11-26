import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInviteTemplate } from './use-invite-template';
import { DEFAULT_TEMPLATE } from '@/features/admin/lib/template-defaults';

const STORAGE_KEY = 'aira:invite-template:v5';

// jsdom mock de localStorage (algumas versões expõem objeto incompleto).
function makeLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
  };
}

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', {
    value: makeLocalStorage(),
    writable: true,
    configurable: true,
  });
});

describe('useInviteTemplate', () => {
  beforeEach(() => {
    window.localStorage.removeItem(STORAGE_KEY);
  });

  it('retorna o default quando localStorage está vazio', () => {
    const { result } = renderHook(() => useInviteTemplate());
    expect(result.current.template).toEqual(DEFAULT_TEMPLATE);
  });

  it('persiste em localStorage quando salva', () => {
    const { result } = renderHook(() => useInviteTemplate());
    act(() => {
      result.current.save({ ...DEFAULT_TEMPLATE, cta_label_admin: 'Custom CTA' });
    });
    expect(result.current.template.cta_label_admin).toBe('Custom CTA');
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).cta_label_admin).toBe('Custom CTA');
  });

  it('hidrata a partir de localStorage existente', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_TEMPLATE, cta_label_admin: 'Persisted' }));
    const { result } = renderHook(() => useInviteTemplate());
    expect(result.current.template.cta_label_admin).toBe('Persisted');
  });

  it('reset volta ao default e remove do localStorage', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_TEMPLATE, cta_label_admin: 'X' }));
    const { result } = renderHook(() => useInviteTemplate());
    act(() => { result.current.reset(); });
    expect(result.current.template).toEqual(DEFAULT_TEMPLATE);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
