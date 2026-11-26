import tokens from "@aira/design-tokens/tokens.json";

export function SpacingPage() {
  const spacingTokens = Object.entries(tokens.spacing).filter(
    ([key]) => !key.startsWith("$")
  ) as [string, { $value: string }][];

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-h3 mb-1">Spacing</h1>
      <p className="text-muted-foreground mb-8">4px base grid. All spacing values are multiples of 4.</p>

      <div className="space-y-4">
        {spacingTokens.map(([token, { $value }]) => (
          <div key={token} className="flex items-center gap-4">
            <span className="w-10 text-right text-xs font-mono text-primary">{token}</span>
            <div
              className="h-6 rounded bg-primary transition-all"
              style={{ width: $value }}
            />
            <span className="text-xs text-muted-foreground">{$value}</span>
            <span className="text-xs text-muted-foreground/50">p-{token} / gap-{token}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
