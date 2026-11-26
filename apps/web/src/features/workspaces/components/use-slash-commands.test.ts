import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useSlashCommands,
  filterSlashCommands,
  type SlashCommandOption,
} from './use-slash-commands';

const CMDS: SlashCommandOption[] = [
  { id: 'a', label: 'Inovação', description: 'time original' },
  { id: 'b', label: 'Inovação v2', description: 'revisão de qualidade' },
];

/** Evento de teclado mínimo aceito por handleKeyDown. */
function key(k: string) {
  return { key: k, preventDefault: vi.fn() };
}

describe('useSlashCommands', () => {
  it("fechado sem '/' e aberto ao começar com '/'", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useSlashCommands({ value, commands: CMDS }),
      { initialProps: { value: 'olá' } }
    );
    expect(result.current.open).toBe(false);
    rerender({ value: '/' });
    expect(result.current.open).toBe(true);
    expect(result.current.matches.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it("filtra (sem acento) pelo texto depois da '/'", () => {
    const { result } = renderHook(() => useSlashCommands({ value: '/v2', commands: CMDS }));
    expect(result.current.matches.map((m) => m.id)).toEqual(['b']);
  });

  it("sem commands, '/' não ativa o menu nem consome teclas", () => {
    const { result } = renderHook(() => useSlashCommands({ value: '/x', commands: [] }));
    expect(result.current.open).toBe(false);
    expect(result.current.handleKeyDown(key('ArrowDown'))).toBe(false);
  });

  it('ArrowDown move o ativo; Enter seleciona e limpa o input', () => {
    const onSelect = vi.fn();
    const onClearInput = vi.fn();
    const { result } = renderHook(() =>
      useSlashCommands({ value: '/', commands: CMDS, onSelect, onClearInput })
    );
    act(() => void result.current.handleKeyDown(key('ArrowDown')));
    act(() => void result.current.handleKeyDown(key('Enter')));
    expect(onSelect).toHaveBeenCalledWith('b');
    expect(onClearInput).toHaveBeenCalled();
  });

  it('Escape dispensa o menu', () => {
    const { result } = renderHook(() => useSlashCommands({ value: '/', commands: CMDS }));
    expect(result.current.open).toBe(true);
    act(() => void result.current.handleKeyDown(key('Escape')));
    expect(result.current.open).toBe(false);
  });

  it('handleKeyDown não consome teclas quando fechado', () => {
    const { result } = renderHook(() =>
      useSlashCommands({ value: 'texto normal', commands: CMDS })
    );
    expect(result.current.handleKeyDown(key('Enter'))).toBe(false);
  });
});

// Fonte única de filtragem do "/" — usada pelo hook (textarea) e pelo
// SlashEditor (token inline). A interação do editor rico é validada à parte.
describe('filterSlashCommands', () => {
  it('query vazia devolve todas as opções', () => {
    expect(filterSlashCommands(CMDS, '').map((m) => m.id)).toEqual(['a', 'b']);
  });

  it("filtra por label sem acento ('inov' casa 'Inovação')", () => {
    expect(filterSlashCommands(CMDS, 'inov').map((m) => m.id)).toEqual(['a', 'b']);
    expect(filterSlashCommands(CMDS, 'v2').map((m) => m.id)).toEqual(['b']);
  });

  it('filtra também pela description', () => {
    expect(filterSlashCommands(CMDS, 'qualidade').map((m) => m.id)).toEqual(['b']);
  });

  it('sem casamento devolve vazio', () => {
    expect(filterSlashCommands(CMDS, 'xyz')).toEqual([]);
  });
});
