import * as React from "react";

import { cn } from "../lib/utils";

/**
 * InputGroup — prefix/suffix wrapper for Input.
 *
 * Usage:
 *   <InputGroup>
 *     <InputGroupPrefix><Search className="size-4" /></InputGroupPrefix>
 *     <Input placeholder="Search..." />
 *     <InputGroupSuffix><Kbd>⌘K</Kbd></InputGroupSuffix>
 *   </InputGroup>
 */

function InputGroup({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        "flex items-center h-9 w-full rounded-md border border-input bg-transparent",
        "hover:border-accent hover:bg-accent/10 dark:hover:bg-accent/20",
        "transition-[color,box-shadow,background-color]",
        "dark:bg-input/30",
        "[&_input]:border-0 [&_input]:bg-transparent [&_input]:shadow-none [&_input]:ring-0",
        "[&_input]:focus-visible:ring-0 [&_input]:hover:bg-transparent [&_input]:hover:border-transparent",
        "[&_input]:dark:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

function InputGroupPrefix({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group-prefix"
      className={cn(
        "flex items-center justify-center pl-3 text-muted-foreground",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

function InputGroupSuffix({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group-suffix"
      className={cn(
        "flex items-center justify-center pr-3 text-muted-foreground",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

export { InputGroup, InputGroupPrefix, InputGroupSuffix };
