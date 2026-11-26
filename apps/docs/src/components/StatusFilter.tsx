import { useEffect, useState } from "react";
import { SlidersHorizontal, Check, AlertCircle, List } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@aira/ui/components/dropdown-menu";

type Status = "all" | "ready" | "construction";
const KEY = "aira-docs-status-filter";

export function StatusFilter() {
  const [value, setValue] = useState<Status>("all");

  useEffect(() => {
    const stored = (localStorage.getItem(KEY) as Status | null) || "all";
    setValue(stored);
    document.documentElement.dataset.statusFilter = stored;
  }, []);

  const onChange = (next: string) => {
    const v = next as Status;
    setValue(v);
    localStorage.setItem(KEY, v);
    document.documentElement.dataset.statusFilter = v;
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Filtrar por status"
        className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground hover:bg-accent/10 transition-[color,background-color] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <SlidersHorizontal className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" size="xs" className="min-w-[10rem]">
        <DropdownMenuLabel className="text-tiny font-mono text-muted-foreground uppercase tracking-wider">
          Status
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          <DropdownMenuRadioItem value="all">
            <List className="size-3" aria-hidden="true" />
            Todos
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="ready">
            <Check className="size-3 text-success" aria-hidden="true" />
            Pronto
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="construction">
            <AlertCircle className="size-3 text-warning" aria-hidden="true" />
            Em construção
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
