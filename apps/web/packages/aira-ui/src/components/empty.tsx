import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

const emptyVariants = cva(
  "flex flex-col items-center justify-center text-center",
  {
    variants: {
      variant: {
        default: "py-12 px-4",
        compact: "py-6 px-4",
        "full-page": "min-h-[60vh] py-16 px-4",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Empty({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof emptyVariants>) {
  return (
    <div
      data-slot="empty"
      className={cn(emptyVariants({ variant }), className)}
      {...props}
    />
  );
}

function EmptyIcon({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-icon"
      className={cn(
        "flex items-center justify-center size-12 rounded-full bg-muted text-muted-foreground mb-4",
        "[&_svg]:size-6",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function EmptyTitle({
  className,
  ...props
}: React.ComponentProps<"h3">) {
  return (
    <h3
      data-slot="empty-title"
      className={cn(
        "text-lg font-semibold text-foreground mb-1",
        className,
      )}
      {...props}
    />
  );
}

function EmptyDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="empty-description"
      className={cn(
        "text-sm text-muted-foreground max-w-sm mb-4",
        className,
      )}
      {...props}
    />
  );
}

function EmptyAction({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-action"
      className={cn("flex items-center gap-2", className)}
      {...props}
    />
  );
}

export { Empty, EmptyIcon, EmptyTitle, EmptyDescription, EmptyAction, emptyVariants };
