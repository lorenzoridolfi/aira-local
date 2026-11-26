import tokens from "@aira/design-tokens/tokens.json";

export function RadiusPage() {
  const radiusTokens = Object.entries(tokens.radius).filter(
    ([key]) => !key.startsWith("$")
  ) as [string, { $value: string; $description?: string }][];

  return (
    <div className="max-w-4xl mx-auto">
      <h1 className="text-h3 mb-1">Border Radius</h1>
      <p className="text-muted-foreground mb-8">10 radius tokens. Flat design — elevation via borders, not shadows.</p>

      <div className="grid grid-cols-5 gap-6">
        {radiusTokens.map(([token, { $value, $description }]) => (
          <div key={token} className="text-center">
            <div
              className="w-16 h-16 border-2 border-primary mx-auto mb-3"
              style={{ borderRadius: $value }}
            />
            <div className="text-sm font-medium">{token}</div>
            <div className="text-xs font-mono text-muted-foreground">{$value}</div>
            {$description && (
              <div className="text-xs text-muted-foreground/60 mt-0.5">{$description}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
