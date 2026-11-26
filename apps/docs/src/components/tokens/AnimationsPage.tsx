import { useState } from "react";
import tokens from "@aira/design-tokens/tokens.json";

function TransitionBar({ name, duration }: { name: string; duration: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="flex items-center gap-6">
      <span className="w-20 text-xs font-mono text-primary">{name}</span>
      <div
        className="flex-1 cursor-pointer overflow-hidden"
        onMouseEnter={() => setExpanded(true)}
        onMouseLeave={() => setExpanded(false)}
      >
        <div
          className="h-10 rounded-lg bg-primary"
          style={{
            width: expanded ? "100%" : "40px",
            transition: `width ${duration} ease`,
          }}
        />
      </div>
      <span className="text-xs text-muted-foreground w-16">{duration}</span>
    </div>
  );
}

export function AnimationsPage() {
  const { shimmer, transition } = tokens.animation;

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-h3 mb-1">Animations</h1>
      <p className="text-muted-foreground mb-8">Transition speeds and shimmer effect.</p>

      {/* Transitions */}
      <h2 className="text-lg font-semibold mb-4">Transitions</h2>
      <div className="space-y-6 mb-10">
        {Object.entries(transition).map(([name, token]) => (
          <TransitionBar key={name} name={name} duration={token.$value} />
        ))}
      </div>

      {/* Shimmer */}
      <h2 className="text-lg font-semibold mb-4">Shimmer</h2>
      <p className="text-sm text-muted-foreground mb-4">
        {shimmer.duration.$value} {shimmer.easing.$value} — used for skeleton loading states
      </p>
      <div className="space-y-3">
        <div className="h-4 w-3/4 rounded bg-muted relative overflow-hidden">
          <div
            className="absolute inset-0"
            style={{
              background: "linear-gradient(90deg, transparent, var(--shimmer-highlight), transparent)",
              animation: `shimmer ${shimmer.duration.$value} ${shimmer.easing.$value} infinite`,
            }}
          />
        </div>
        <div className="h-4 w-1/2 rounded bg-muted relative overflow-hidden">
          <div
            className="absolute inset-0"
            style={{
              background: "linear-gradient(90deg, transparent, var(--shimmer-highlight), transparent)",
              animation: `shimmer ${shimmer.duration.$value} ${shimmer.easing.$value} infinite`,
              animationDelay: "0.3s",
            }}
          />
        </div>
        <div className="h-4 w-2/3 rounded bg-muted relative overflow-hidden">
          <div
            className="absolute inset-0"
            style={{
              background: "linear-gradient(90deg, transparent, var(--shimmer-highlight), transparent)",
              animation: `shimmer ${shimmer.duration.$value} ${shimmer.easing.$value} infinite`,
              animationDelay: "0.6s",
            }}
          />
        </div>
      </div>
    </div>
  );
}
