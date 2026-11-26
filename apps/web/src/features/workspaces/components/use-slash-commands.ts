/**
 * useSlashCommands — lógica do menu de barra "/" do composer.
 *
 * Encapsula: detectar o "/" no início do input, filtrar as opções, manter o
 * item ativo e tratar o teclado (setas/Enter/Tab/Esc). É agnóstico de UI — a
 * apresentação fica no SlashMenu. Fica fora do PromptBar para ser testável
 * isolado e reaproveitável por outros composers.
 *
 * O input é externo (o textarea do composer detém o foco), então o teclado é
 * tratado aqui e devolvido via handleKeyDown — diferente do cmdk (Command do
 * DS), que assume um input próprio focado.
 */

import { useCallback, useMemo, useState } from 'react';

/** Opção do menu "/" — um destino escolhível (ex.: um time). */
export interface SlashCommandOption {
  id: string;
  label: string;
  description?: string;
}

/** Minúsculas + sem acento, para casar "Inovação" com "inovacao". */
export function normalizeText(text: string): string {
  return text.toLowerCase().normalize('NFD').replaceAll(/[̀-ͯ]/g, '');
}

/** Filtra as opções do "/" pela query (texto após a barra), sem acento.
    Fonte única usada tanto pelo hook (textarea) quanto pelo SlashEditor (rico). */
export function filterSlashCommands(
  commands: SlashCommandOption[],
  query: string
): SlashCommandOption[] {
  const q = normalizeText(query);
  return commands.filter(
    (o) =>
      !q ||
      normalizeText(o.label).includes(q) ||
      (o.description ? normalizeText(o.description).includes(q) : false)
  );
}

export interface UseSlashCommandsParams {
  /** Valor atual do input do composer. */
  value: string;
  /** Opções; vazio/ausente desativa o menu (o "/" vira texto normal). */
  commands?: SlashCommandOption[];
  /** Escolha de uma opção (id) ou limpeza (null). */
  onSelect?: (id: string | null) => void;
  /** Limpa o input ao escolher (o "/query" sai). */
  onClearInput?: () => void;
  /** Roda após escolher (ex.: refocar o textarea). */
  onAfterSelect?: () => void;
}

export interface SlashCommandsApi {
  /** Menu visível (há matches e não foi dispensado com Esc). */
  open: boolean;
  /** Opções filtradas pela query depois da "/". */
  matches: SlashCommandOption[];
  /** Índice ativo (clamp em matches). */
  activeIndex: number;
  /** Move o item ativo (usado no hover do menu). */
  setActive: (index: number) => void;
  /** Escolhe uma opção (id). */
  select: (id: string) => void;
  /** Repasse no onChange do input — reabre o menu ao redigitar "/". */
  notifyChange: (next: string) => void;
  /** Intercepta o keydown do input; retorna true se consumiu (não envie). */
  handleKeyDown: (e: Pick<React.KeyboardEvent, 'key' | 'preventDefault'>) => boolean;
}

export function useSlashCommands({
  value,
  commands,
  onSelect,
  onClearInput,
  onAfterSelect,
}: UseSlashCommandsParams): SlashCommandsApi {
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const enabled = !!commands && commands.length > 0;
  const query = enabled && value.startsWith('/') ? value.slice(1) : null;

  const matches = useMemo(() => {
    if (query === null) return [];
    return filterSlashCommands(commands ?? [], query);
  }, [commands, query]);

  const open = matches.length > 0 && !dismissed;
  const activeIndex = Math.min(active, Math.max(0, matches.length - 1));

  const select = useCallback(
    (id: string) => {
      onSelect?.(id);
      onClearInput?.();
      setDismissed(false);
      setActive(0);
      onAfterSelect?.();
    },
    [onSelect, onClearInput, onAfterSelect]
  );

  const notifyChange = useCallback((next: string) => {
    setActive(0);
    if (!next.startsWith('/')) setDismissed(false);
  }, []);

  const handleKeyDown = useCallback(
    (e: Pick<React.KeyboardEvent, 'key' | 'preventDefault'>) => {
      if (!open) return false;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((i) => (i + 1) % matches.length);
        return true;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((i) => (i - 1 + matches.length) % matches.length);
        return true;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        select(matches[activeIndex].id);
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissed(true);
        return true;
      }
      return false;
    },
    [open, matches, activeIndex, select]
  );

  return { open, matches, activeIndex, setActive, select, notifyChange, handleKeyDown };
}
