import * as React from "react";
import { Search, X } from "lucide-react";

import { cn } from "../lib/utils";
import { Input } from "./input";
import { Button } from "./button";

interface FilterToolbarProps {
  search: string;
  onSearchChange: (v: string) => void;
  searchPlaceholder?: string;
  /** Right-aligned actions slot — buttons, view toggles, etc. */
  actions?: React.ReactNode;
  /** Aplica ao wrapper externo. */
  className?: string;
}

function FilterToolbar({
  search,
  onSearchChange,
  searchPlaceholder = "Buscar...",
  actions,
  className,
}: FilterToolbarProps) {
  const hasSearch = !!search;

  return (
    <div
      data-slot="filter-toolbar"
      className={cn("flex flex-col gap-3 mb-6", className)}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-9 bg-transparent"
          />
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {hasSearch && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onSearchChange("")}
              className="gap-1.5 text-muted-foreground"
            >
              <X className="size-3.5" />
              Limpar
            </Button>
          )}
          {actions}
        </div>
      </div>
    </div>
  );
}

export { FilterToolbar };
