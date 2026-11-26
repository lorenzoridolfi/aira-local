import { LayoutGrid, List } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "../components/tabs";
import { cn } from "../lib/utils";

export type ViewMode = "grid" | "list";

interface ViewModeToggleProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  className?: string;
}

/**
 * ViewModeToggle — par de ícones grid/list em tray do DS. Wrappa Tabs do
 * componente do DS (variant="tray", size="xs") com TabsTrigger icon-only.
 * O tray (bg-accent/10 p-1) e o estado ativo (bg-accent/10 dark:bg-accent/20)
 * vêm do próprio Tabs — sem override de classes.
 *
 * Controlled component: pai gerencia `viewMode` e recebe callbacks.
 */
export function ViewModeToggle({ viewMode, onViewModeChange, className }: ViewModeToggleProps) {
  return (
    <Tabs
      value={viewMode}
      onValueChange={(value) => onViewModeChange(value as ViewMode)}
      data-slot="view-mode-toggle"
      className={cn("w-fit", className)}
    >
      <TabsList variant="tray" size="xs">
        <TabsTrigger value="grid" aria-label="Grid view">
          <LayoutGrid className="h-3.5 w-3.5" />
        </TabsTrigger>
        <TabsTrigger value="list" aria-label="List view">
          <List className="h-3.5 w-3.5" />
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
