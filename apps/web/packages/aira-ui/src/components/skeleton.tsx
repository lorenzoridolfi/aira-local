import { cn } from "../lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("relative overflow-hidden rounded-md bg-muted", className)}
      {...props}
    >
      <span
        aria-hidden
        className="absolute inset-0 -translate-x-full animate-[shimmer_1.8s_ease-in-out_infinite]"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, var(--shimmer-highlight) 50%, transparent 100%)",
        }}
      />
    </div>
  );
}

export { Skeleton };
