import * as React from "react";

import { cn } from "../lib/utils";

/**
 * ButtonGroup — groups multiple buttons with shared border/radius.
 *
 * Usage:
 *   <ButtonGroup>
 *     <Button variant="outline">Left</Button>
 *     <Button variant="outline">Center</Button>
 *     <Button variant="outline">Right</Button>
 *   </ButtonGroup>
 */
function ButtonGroup({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="button-group"
      role="group"
      className={cn(
        "inline-flex items-center",
        "[&>*]:rounded-none [&>*]:border-r-0",
        "[&>*:first-child]:rounded-l-[var(--radius-button-md)]",
        "[&>*:last-child]:rounded-r-[var(--radius-button-md)] [&>*:last-child]:border-r",
        className,
      )}
      {...props}
    />
  );
}

export { ButtonGroup };
