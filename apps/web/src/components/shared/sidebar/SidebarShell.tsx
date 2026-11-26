import { type ReactNode, type DragEventHandler } from "react";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { cn } from "@/lib/utils";

interface SidebarShellProps {
  children: ReactNode;
  /** Width preset. "md" = 220px (padding p-3). "lg" = 260px (padding p-4). */
  width?: "md" | "lg";
  /** Gap between direct children inside the inner flex stack. */
  gap?: "none" | "sm" | "md";
  /** Quando true, anima largura/borda para 0 (colapsa com transição). */
  collapsed?: boolean;
  className?: string;
  contentClassName?: string;
  onDragOver?: DragEventHandler<HTMLElement>;
  onDragLeave?: DragEventHandler<HTMLElement>;
  onDrop?: DragEventHandler<HTMLElement>;
  ariaLabel?: string;
}

export function SidebarShell({
  children,
  width = "md",
  gap = "sm",
  collapsed = false,
  className,
  contentClassName,
  onDragOver,
  onDragLeave,
  onDrop,
  ariaLabel,
}: SidebarShellProps) {
  return (
    <aside
      aria-label={ariaLabel}
      aria-hidden={collapsed || undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        "bg-transparent border-border shrink-0 flex flex-col overflow-hidden transition-[width,border-right-width] duration-300 ease-in-out",
        collapsed ? "w-0 border-r-0" : "border-r",
        !collapsed && width === "md" && "w-[220px]",
        !collapsed && width === "lg" && "w-[260px]",
        className,
      )}
    >
      <ScrollArea
        className={cn(
          "flex-1 shrink-0",
          width === "md" ? "w-[220px]" : "w-[260px]",
        )}
      >
        <div
          className={cn(
            "flex flex-col min-w-0",
            width === "md" ? "p-3 pt-8" : "p-4 pt-8",
            gap === "sm" && "gap-2",
            gap === "md" && "gap-4",
            contentClassName,
          )}
        >
          {children}
        </div>
      </ScrollArea>
    </aside>
  );
}
