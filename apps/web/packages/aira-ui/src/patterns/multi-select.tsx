"use client";

import * as React from "react";
import { CheckIcon, ChevronsUpDownIcon, XIcon } from "lucide-react";

import { cn } from "../lib/utils";
import { Badge } from "../components/badge";
import { Button } from "../components/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../components/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../components/popover";

interface MultiSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface MultiSelectProps {
  options: MultiSelectOption[];
  value?: string[];
  onValueChange?: (value: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  maxDisplayed?: number;
  className?: string;
  disabled?: boolean;
}

function MultiSelect({
  options,
  value = [],
  onValueChange,
  placeholder = "Select options...",
  searchPlaceholder = "Search...",
  emptyMessage = "No results found.",
  maxDisplayed = 3,
  className,
  disabled = false,
}: MultiSelectProps) {
  const [open, setOpen] = React.useState(false);

  const selectedOptions = options.filter((opt) => value.includes(opt.value));

  const handleSelect = (selectedValue: string) => {
    const next = value.includes(selectedValue)
      ? value.filter((v) => v !== selectedValue)
      : [...value, selectedValue];
    onValueChange?.(next);
  };

  const handleRemove = (
    removedValue: string,
    e: React.MouseEvent | React.KeyboardEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    onValueChange?.(value.filter((v) => v !== removedValue));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          data-slot="multi-select-trigger"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "w-full justify-between font-normal h-auto min-h-9",
            !value.length && "text-muted-foreground",
            className,
          )}
        >
          <div className="flex flex-wrap items-center gap-1">
            {selectedOptions.length === 0 && placeholder}
            {selectedOptions.slice(0, maxDisplayed).map((option) => (
              <Badge
                key={option.value}
                variant="secondary"
                className="px-1.5 py-0 text-xs"
              >
                {option.label}
                <button
                  type="button"
                  className="ml-1 rounded-full outline-none hover:text-foreground"
                  onMouseDown={(e) => handleRemove(option.value, e)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleRemove(option.value, e);
                  }}
                >
                  <XIcon className="size-3" />
                  <span className="sr-only">Remove {option.label}</span>
                </button>
              </Badge>
            ))}
            {selectedOptions.length > maxDisplayed && (
              <Badge variant="secondary" className="px-1.5 py-0 text-xs">
                +{selectedOptions.length - maxDisplayed} more
              </Badge>
            )}
          </div>
          <ChevronsUpDownIcon className="ml-auto size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyMessage}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  onSelect={handleSelect}
                  keywords={[option.label]}
                >
                  <div
                    className={cn(
                      "mr-2 flex size-4 items-center justify-center rounded-sm border border-primary",
                      value.includes(option.value)
                        ? "bg-primary text-primary-foreground"
                        : "opacity-50 [&_svg]:invisible",
                    )}
                  >
                    <CheckIcon className="size-3" />
                  </div>
                  {option.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export { MultiSelect };
export type { MultiSelectOption, MultiSelectProps };
