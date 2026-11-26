import { useState } from "react";
import tokens from "@aira/design-tokens/tokens.json";
import { Card } from "@aira/ui/components/card";
import { CopyChip } from "../CopyChip";

type ColorEntry = { $value: string; $description?: string };
type ColorGroup = Record<string, ColorEntry>;

const OPACITY_STOPS = [10, 20, 30, 50, 70, 90] as const;

/**
 * One semantic token rendered as a list row.
 * - Big swatch on the left uses the live CSS var (so it follows the global
 *   light/dark toggle automatically — no side-by-side comparison).
 * - Tailwind utilities (bg-X / text-X / border-X) shown as copyable chips.
 * - Opacity scale on the right reveals how /10 .. /90 modifiers render.
 */
function ColorRow({
  token,
  description,
}: {
  token: string;
  description?: string;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const cssVar = `var(--${token})`;

  const utilities = [`bg-${token}`, `text-${token}`, `border-${token}`];

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <Card className="overflow-hidden gap-0 rounded-lg py-0 hover:border-primary/40 transition-colors">
      <div className="flex items-stretch">
        {/* Big swatch */}
        <button
          type="button"
          className="w-24 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          style={{ background: cssVar }}
          onClick={() => copy(cssVar)}
          aria-label={`Copy var(--${token})`}
          title={`var(--${token})`}
        />

        {/* Body */}
        <div className="flex-1 p-3 min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <code className="text-small font-mono font-medium text-foreground">--{token}</code>
            <code className="text-caption font-mono text-muted-foreground truncate">
              {cssVar}
            </code>
          </div>

          {description && (
            <p className="text-caption text-muted-foreground mt-1">{description}</p>
          )}

          {/* Tailwind utilities */}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {utilities.map((u) => (
              <CopyChip key={u} value={u} size="xs" />
            ))}
          </div>
        </div>

        {/* Opacity scale */}
        <div className="hidden md:flex shrink-0 border-l border-border">
          {OPACITY_STOPS.map((stop) => (
            <button
              type="button"
              key={stop}
              onClick={() => copy(`bg-${token}/${stop}`)}
              className="w-12 flex flex-col items-center justify-end pb-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              style={{
                background: `color-mix(in oklch, ${cssVar} ${stop}%, transparent)`,
              }}
              aria-label={`Copy bg-${token}/${stop}`}
              title={`bg-${token}/${stop}`}
            >
              <span className="text-tiny font-mono text-muted-foreground bg-card/70 px-1 rounded-sm">
                /{stop}
              </span>
            </button>
          ))}
        </div>
      </div>
    </Card>
  );
}

function ColorList({
  title,
  subtitle,
  colors,
}: {
  title: string;
  subtitle?: string;
  colors: ColorGroup;
}) {
  const items = Object.entries(colors).filter(
    ([, t]) => typeof t === "object" && t !== null && "$value" in t,
  );
  if (items.length === 0) return null;

  return (
    <section className="mb-8">
      <h2 className="text-h4 mb-1">{title}</h2>
      {subtitle && <p className="text-small text-muted-foreground mb-4">{subtitle}</p>}
      <div className="flex flex-col gap-2">
        {items.map(([name, token]) => (
          <ColorRow key={name} token={name} description={token.$description} />
        ))}
      </div>
    </section>
  );
}

export function ColorsPage() {
  const light = tokens.color.light as ColorGroup;
  const brand = tokens.color.brand as Record<string, ColorEntry | Record<string, ColorEntry>>;

  const semantic: ColorGroup = {};
  const source: ColorGroup = {};
  const chart: ColorGroup = {};
  const sidebar: ColorGroup = {};

  for (const [key, val] of Object.entries(light)) {
    if (typeof val !== "object" || !("$value" in val)) continue;
    if (key.startsWith("source-")) source[key] = val;
    else if (key.startsWith("chart-")) chart[key] = val;
    else if (key.startsWith("sidebar")) sidebar[key] = val;
    else semantic[key] = val;
  }

  const airaPink = brand["aira-pink"] as ColorEntry | undefined;
  const spaceColors = brand["space-colors"] as Record<string, ColorEntry> | undefined;

  return (
    <div className="max-w-5xl mx-auto">
      <h1 className="text-h3 mb-1">Colors</h1>
      <p className="text-muted-foreground mb-8">
        OKLCH semantic tokens. Cores acompanham o tema global do catálogo (toggle no rodapé do
        sidebar). Clique no swatch principal para copiar o <code className="text-caption font-mono">var(--token)</code>;
        clique nas chips de Tailwind para copiar a utility com a opacidade correspondente.
      </p>

      <ColorList
        title="Semantic"
        subtitle="Core design tokens — usados na maioria dos componentes."
        colors={semantic}
      />
      <ColorList
        title="Source"
        subtitle="Indicadores de origem de conteúdo (news, social, research...)"
        colors={source}
      />
      <ColorList
        title="Chart"
        subtitle="Paleta para visualizações de dados (Recharts)."
        colors={chart}
      />
      <ColorList
        title="Sidebar"
        subtitle="Tokens específicos do componente Sidebar."
        colors={sidebar}
      />

      {/* Brand */}
      {airaPink && (
        <ColorList
          title="Brand"
          subtitle="Cores fixas que NÃO mudam com o tema."
          colors={{ "aira-pink": airaPink }}
        />
      )}

      {/* Space colors — these are actual hex values, not theme tokens */}
      {spaceColors && (
        <section className="mb-8">
          <h2 className="text-h4 mb-1">Space Colors</h2>
          <p className="text-small text-muted-foreground mb-4">
            Cores fixas para customização de Space — não são theme tokens, são hex literais.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {Object.entries(spaceColors).map(([name, token]) => {
              if (!token?.$value) return null;
              return (
                <Card
                  key={name}
                  className="overflow-hidden gap-0 py-0 rounded-lg cursor-pointer hover:border-primary/40 transition-colors"
                  onClick={() => navigator.clipboard.writeText(token.$value)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) =>
                    (e.key === "Enter" || e.key === " ") && navigator.clipboard.writeText(token.$value)
                  }
                  aria-label={`Copy ${token.$value}`}
                  title={`Click to copy ${token.$value}`}
                >
                  <div className="h-12" style={{ background: token.$value }} aria-hidden="true" />
                  <div className="p-2">
                    <div className="text-caption font-mono font-medium">{name}</div>
                    <div className="text-tiny font-mono text-muted-foreground truncate">
                      {token.$value}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
