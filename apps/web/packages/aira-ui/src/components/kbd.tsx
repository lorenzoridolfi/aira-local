import * as React from "react";

import { cn } from "../lib/utils";

function Kbd({
  className,
  ...props
}: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "inline-flex items-center justify-center h-5 min-w-5 px-1.5",
        "rounded border border-border bg-muted text-muted-foreground",
        "text-[10px] font-medium font-mono leading-none",
        "shadow-[0_1px_0_1px] shadow-border/50",
        className,
      )}
      {...props}
    />
  );
}

export { Kbd };
