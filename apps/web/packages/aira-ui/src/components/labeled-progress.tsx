import * as React from "react";

import { cn } from "../lib/utils";
import { Progress } from "./progress";

interface LabeledProgressProps {
  label: React.ReactNode;
  /** Percentage 0–100. */
  value: number;
  /** Right-aligned summary (e.g., "12 / 100 · 12%"). */
  meta?: React.ReactNode;
  className?: string;
  /** Forwarded to the inner Progress (e.g., "h-1" for a thinner bar). */
  progressClassName?: string;
  labelClassName?: string;
  metaClassName?: string;
}

function LabeledProgress({
  label,
  value,
  meta,
  className,
  progressClassName,
  labelClassName,
  metaClassName,
}: LabeledProgressProps) {
  return (
    <div
      data-slot="labeled-progress"
      className={cn("flex flex-col gap-1.5", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "text-xs font-medium text-foreground leading-tight",
            labelClassName,
          )}
        >
          {label}
        </span>
        {meta && (
          <span
            className={cn(
              "text-[10px] text-muted-foreground tabular-nums shrink-0",
              metaClassName,
            )}
          >
            {meta}
          </span>
        )}
      </div>
      <Progress value={value} className={progressClassName} />
    </div>
  );
}

export { LabeledProgress };
