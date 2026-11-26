"use client";

import * as React from "react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "../components/command";

// ---------------------------------------------------------------------------
// useCommandPalette — keyboard shortcut hook
// ---------------------------------------------------------------------------

interface UseCommandPaletteOptions {
  /** Keyboard shortcut key (default: "k") */
  key?: string;
  /** Require modifier key (default: true — uses Ctrl/Cmd) */
  withModifier?: boolean;
}

function useCommandPalette({
  key = "k",
  withModifier = true,
}: UseCommandPaletteOptions = {}) {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === key && (!withModifier || e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };

    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [key, withModifier]);

  return { open, setOpen } as const;
}

// ---------------------------------------------------------------------------
// CommandPaletteGroup — typed group definition
// ---------------------------------------------------------------------------

interface CommandPaletteItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  onSelect: () => void;
  disabled?: boolean;
}

interface CommandPaletteGroup {
  heading: string;
  items: CommandPaletteItem[];
}

// ---------------------------------------------------------------------------
// CommandPalette — pre-built dialog with groups
// ---------------------------------------------------------------------------

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: CommandPaletteGroup[];
  placeholder?: string;
  emptyMessage?: string;
}

function CommandPalette({
  open,
  onOpenChange,
  groups,
  placeholder = "Type a command or search...",
  emptyMessage = "No results found.",
}: CommandPaletteProps) {
  const runCommand = React.useCallback(
    (command: () => void) => {
      onOpenChange(false);
      command();
    },
    [onOpenChange],
  );

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder={placeholder} />
      <CommandList>
        <CommandEmpty>{emptyMessage}</CommandEmpty>
        {groups.map((group, index) => (
          <React.Fragment key={group.heading}>
            {index > 0 && <CommandSeparator />}
            <CommandGroup heading={group.heading}>
              {group.items.map((item) => (
                <CommandItem
                  key={item.id}
                  disabled={item.disabled}
                  onSelect={() => runCommand(item.onSelect)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.shortcut && (
                    <CommandShortcut>{item.shortcut}</CommandShortcut>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </React.Fragment>
        ))}
      </CommandList>
    </CommandDialog>
  );
}

export { CommandPalette, useCommandPalette };
export type {
  CommandPaletteProps,
  CommandPaletteGroup,
  CommandPaletteItem,
  UseCommandPaletteOptions,
};
