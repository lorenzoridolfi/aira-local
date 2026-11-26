import * as React from "react";

import { cn } from "../lib/utils";

/**
 * Typography components — semantic text elements styled with Aira design tokens.
 * Complements the Heading component with body-level text primitives.
 */

function Paragraph({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="paragraph"
      className={cn("leading-relaxed [&:not(:first-child)]:mt-4", className)}
      {...props}
    />
  );
}

function Lead({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="lead"
      className={cn("text-xl text-muted-foreground leading-relaxed", className)}
      {...props}
    />
  );
}

function Blockquote({
  className,
  ...props
}: React.ComponentProps<"blockquote">) {
  return (
    <blockquote
      data-slot="blockquote"
      className={cn(
        "border-l-2 border-primary/30 pl-4 italic text-muted-foreground",
        "[&:not(:first-child)]:mt-4",
        className,
      )}
      {...props}
    />
  );
}

function InlineCode({
  className,
  ...props
}: React.ComponentProps<"code">) {
  return (
    <code
      data-slot="inline-code"
      className={cn(
        "relative rounded bg-muted px-[0.3rem] py-[0.2rem] font-mono text-sm",
        className,
      )}
      {...props}
    />
  );
}

function List({
  className,
  ordered = false,
  ...props
}: React.ComponentProps<"ul"> & { ordered?: boolean }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag
      data-slot="list"
      className={cn(
        "my-4 ml-6 [&>li]:mt-2",
        ordered ? "list-decimal" : "list-disc",
        className,
      )}
      {...(props as any)}
    />
  );
}

function Muted({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="muted"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Paragraph, Lead, Blockquote, InlineCode, List, Muted };
