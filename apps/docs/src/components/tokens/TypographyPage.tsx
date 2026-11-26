import tokens from "@aira/design-tokens/tokens.json";

export function TypographyPage() {
  const sizes = tokens.typography.fontSize;
  const families = tokens.typography.fontFamily;

  const scale = [
    { token: "h1", size: sizes.h1.$value, font: families.heading.$value, weight: 600, spacing: "-0.02em", sample: "Heading 1" },
    { token: "h2", size: sizes.h2.$value, font: families.heading.$value, weight: 600, spacing: "-0.02em", sample: "Heading 2" },
    { token: "h3", size: sizes.h3.$value, font: families.heading.$value, weight: 600, spacing: "-0.02em", sample: "Heading 3" },
    { token: "h4", size: sizes.h4.$value, font: families.body.$value, weight: 600, spacing: "-0.01em", sample: "Heading 4" },
    { token: "body", size: sizes.body.$value, font: families.body.$value, weight: 400, spacing: "normal", sample: "Body text — The quick brown fox jumps over the lazy dog." },
    { token: "small", size: sizes.small.$value, font: families.body.$value, weight: 500, spacing: "normal", sample: "Small text — buttons, labels, UI elements" },
    { token: "caption", size: sizes.caption.$value, font: families.body.$value, weight: 400, spacing: "normal", sample: "Caption text — annotations, helper text" },
    { token: "tiny", size: sizes.tiny.$value, font: families.body.$value, weight: 500, spacing: "0.05em", sample: "Tiny text — micro elements" },
    { token: "mono", size: sizes.body.$value, font: families.mono.$value, weight: 400, spacing: "normal", sample: "const x = 42; // code, tabular nums, terminal" },
    { token: "mono.sm", size: sizes.small.$value, font: families.mono.$value, weight: 500, spacing: "normal", sample: "0123456789 — table cells, kbd, captions" },
  ];

  return (
    <div className="max-w-5xl mx-auto">
      <h1 className="text-h3 mb-1">Typography</h1>
      <p className="text-muted-foreground mb-8">
        DM Sans for headings (h1-h3), Inter for body, system mono stack (<code className="text-caption">ui-monospace</code>) for code/data.
      </p>

      <div className="space-y-0">
        {scale.map((item) => (
          <div key={item.token} className="flex items-baseline gap-5 py-4 border-b border-border">
            <div className="w-16 flex-shrink-0">
              <span className="text-xs font-mono text-primary">{item.token}</span>
            </div>
            <div
              className="flex-1"
              style={{
                fontFamily: item.font,
                fontSize: item.size,
                fontWeight: item.weight,
                letterSpacing: item.spacing,
              }}
            >
              {item.sample}
            </div>
            <div className="text-right flex-shrink-0">
              <div className="text-xs font-mono text-muted-foreground">
                {item.font.split(",")[0].replace(/'/g, "")} {item.weight}
              </div>
              <div className="text-xs font-mono text-muted-foreground/60">
                {item.size} / {item.spacing}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
