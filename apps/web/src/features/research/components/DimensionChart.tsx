import { useMemo, type ComponentProps } from "react";
import { BarChart, Bar, XAxis, YAxis, Cell, CartesianGrid, PieChart, Pie, LabelList } from "recharts";
import { Hash, Tags } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Heading } from "@aira/ui/components/heading";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@aira/ui/components/chart";
import type { AttributeChip } from "@/features/review/types";
import { exibirValores } from "@/features/review/lib/chip-values";
import { CHART_COLORS } from "../lib/chart-palette";
import {
  findOrdinalSet,
  parseCountList,
  parsePercentList,
  parsePlainList,
  parseRange,
} from "../lib/chip-parsers";
import { resolveChartKind } from "../lib/resolve-chart-kind";
import { SectionCard } from "@aira/ui/components/section-card";

interface DimensionChartProps {
  chip: AttributeChip;
  total?: number;
}

function AttributeCard({ label, value: raw }: { label: string; value: string }) {
  const value = exibirValores(raw);
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <Heading variant="h6" as="h3" weight="medium" className="mb-2">{label}</Heading>
      <p className="text-sm text-muted-foreground leading-relaxed">
        {value.trim() ? value : "—"}
      </p>
    </div>
  );
}

export function DimensionChart({ chip, total = 0 }: DimensionChartProps) {
  const kind = resolveChartKind(chip);

  if (kind === "card") {
    return <AttributeCard label={chip.label} value={chip.value} />;
  }

  if (kind === "range-bar") {
    return <RangeBarChart chip={chip} />;
  }

  if (kind === "percent-bar") {
    return <PercentBarChart chip={chip} total={total} />;
  }

  if (kind === "ordinal-bar") {
    return <OrdinalBarChart chip={chip} total={total} />;
  }

  if (kind === "plain-list-bar") {
    return <PlainListBarChart chip={chip} />;
  }

  if (kind === "tag-badges") {
    return <TagBadgesChart chip={chip} />;
  }

  if (kind === "bool-donut") {
    return <BoolDonutChart chip={chip} />;
  }

  return <AttributeCard label={chip.label} value={chip.value} />;
}

function personaCountLabel(count: number): string {
  return `${count} ${count === 1 ? "persona" : "personas"}`;
}

/** Barra do gráfico ordinal. `right` (o texto do tooltip) é pré-calculado junto
 *  com os dados — assim o tooltip não precisa fechar sobre `total`. */
interface OrdinalDatum {
  name: string;
  value: number;
  count: number;
  right: string;
}

/** Linha do tooltip: "<nível>    N personas (x%)". */
function OrdinalTooltipRow({ name, right }: { name: string; right: string }) {
  return (
    <div className="flex flex-1 items-center justify-between gap-3">
      <span className="text-muted-foreground">{name}</span>
      <span className="text-foreground font-medium tabular-nums">{right}</span>
    </div>
  );
}

type TooltipFormatter = NonNullable<
  ComponentProps<typeof ChartTooltipContent>["formatter"]
>;

/* Definido no MÓDULO, não dentro do OrdinalBarChart: componente declarado
   dentro de outro é recriado a cada render do pai, e o React lê a função nova
   como um TIPO novo — desmonta e remonta a subárvore. Tudo o que a linha
   precisa vem do payload da barra, sem closure sobre o escopo do pai. */
const ordinalTooltipFormatter: TooltipFormatter = (_value, _name, item) => {
  const d = item?.payload as OrdinalDatum | undefined;
  if (!d) return null;
  return <OrdinalTooltipRow name={d.name} right={d.right} />;
};

/* ── Range bar ─────────────────────────────────────────── */

/* Posição (%) de cada marca da régua. A posição é a identidade do tick — serve
   de key estável, ao contrário do índice. */
const RANGE_TICKS_PCT = [0, 25, 50, 75, 100];

function RangeBarChart({ chip }: { chip: AttributeChip }) {
  const range = parseRange(chip.value);
  if (!range) return <AttributeCard label={chip.label} value={chip.value} />;

  return (
    <SectionCard title={chip.label} icon={Hash}>
      <div className="py-6">
        <div className="relative h-2 rounded-full bg-muted overflow-visible">
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: `linear-gradient(to right, ${CHART_COLORS[1]}, ${CHART_COLORS[0]})`,
            }}
          />
          {RANGE_TICKS_PCT.map((pct) => (
            <span
              key={pct}
              className="absolute top-1/2 -translate-y-1/2 h-3 w-px bg-foreground/40"
              style={{ left: `${pct}%` }}
            />
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 mt-3">
          <span className="text-sm font-medium">{range.min}</span>
          <span className="text-sm font-medium">{range.max}</span>
        </div>
      </div>
    </SectionCard>
  );
}

/* ── Percent bar (horizontal, integer primeiro) ────────── */

function PercentBarChart({ chip, total }: { chip: AttributeChip; total: number }) {
  const parsed = parsePercentList(chip.value);
  if (parsed.length === 0) return <AttributeCard label={chip.label} value={chip.value} />;

  const items = [...parsed].sort((a, b) => b.value - a.value);

  return (
    <SectionCard title={chip.label} icon={Hash}>
      <ul className="flex flex-col gap-3.5">
        {items.map((it, i) => {
          const color = CHART_COLORS[i % CHART_COLORS.length];
          const count = total > 0 ? Math.round((it.value / 100) * total) : 0;
          return (
            <li key={it.label} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-foreground">{it.label}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {total > 0 && (
                    <span className="font-medium text-foreground">{personaCountLabel(count)}</span>
                  )}
                  {total > 0 ? " " : ""}({it.value}%)
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${it.value}%`, background: color }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

/* ── Ordinal bar (vertical, ordenado por nivel) ────────── */

function OrdinalBarChart({ chip, total }: { chip: AttributeChip; total: number }) {
  const parsed = parsePercentList(chip.value);
  const ordinalSet = findOrdinalSet(parsed.map((p) => p.label));

  const data = useMemo<OrdinalDatum[]>(() => {
    const withCount = parsed.map((p) => {
      const count = total > 0 ? Math.round((p.value / 100) * total) : 0;
      return {
        name: p.label,
        value: p.value,
        count,
        right: total > 0 ? `${personaCountLabel(count)} (${p.value}%)` : `${p.value}%`,
      };
    });
    if (!ordinalSet) return withCount;
    return [...withCount].sort(
      (a, b) => ordinalSet.indexOf(a.name) - ordinalSet.indexOf(b.name),
    );
  }, [parsed, ordinalSet, total]);

  const config = useMemo<ChartConfig>(
    () => ({ value: { label: "%", color: CHART_COLORS[0] } }),
    [],
  );

  if (data.length === 0) return <AttributeCard label={chip.label} value={chip.value} />;

  const labelKey = total > 0 ? "count" : "value";

  return (
    <SectionCard title={chip.label} icon={Hash}>
      <ChartContainer config={config} className="w-full h-[200px]">
        <BarChart data={data} margin={{ top: 22, right: 8, left: 8, bottom: 0 }} barCategoryGap="25%">
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
          <YAxis hide domain={[0, 100]} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                hideLabel
                formatter={ordinalTooltipFormatter}
              />
            }
          />
          <Bar dataKey="value" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]}>
            <LabelList
              dataKey={labelKey}
              position="top"
              className="fill-foreground text-[11px] font-medium tabular-nums"
              formatter={(v: number) => (total > 0 ? `${v}` : `${v}%`)}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
    </SectionCard>
  );
}

/* ── Plain list bar (presenca, altura uniforme) ────────── */

function PlainListBarChart({ chip }: { chip: AttributeChip }) {
  const items = parsePlainList(chip.value);
  const data = useMemo(
    () => items.map((name, i) => ({ name, value: 1, fill: CHART_COLORS[i % CHART_COLORS.length] })),
    [items],
  );
  const config = useMemo<ChartConfig>(() => ({ value: { label: "Presente", color: CHART_COLORS[0] } }), []);

  if (data.length === 0) return <AttributeCard label={chip.label} value={chip.value} />;

  return (
    <SectionCard title={chip.label} icon={Hash}>
      <ChartContainer config={config} className="w-full" style={{ height: Math.max(120, data.length * 32) }}>
        <BarChart data={data} layout="vertical" margin={{ left: 10, right: 16 }}>
          <CartesianGrid horizontal={false} strokeDasharray="3 3" />
          <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={120} tick={{ fontSize: 12 }} />
          <XAxis type="number" hide domain={[0, 1]} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18}>
            {data.map((d) => <Cell key={d.name} fill={d.fill} />)}
          </Bar>
        </BarChart>
      </ChartContainer>
    </SectionCard>
  );
}

/* ── Tag badges (label + count numerico) ───────────────── */

function TagBadgesChart({ chip }: { chip: AttributeChip }) {
  const items = parseCountList(chip.value);
  if (items.length === 0) return <AttributeCard label={chip.label} value={chip.value} />;

  return (
    <SectionCard title={chip.label} icon={Tags}>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {items.map((it) => (
          <Badge key={it.label} variant="secondary" className="gap-1.5 font-normal">
            <span>{it.label}</span>
            <span className="tabular-nums text-[10px] bg-background rounded-full min-w-4 h-4 inline-flex items-center justify-center px-1">
              {it.count}
            </span>
          </Badge>
        ))}
      </div>
    </SectionCard>
  );
}

/* ── Boolean donut ─────────────────────────────────────── */

function BoolDonutChart({ chip }: { chip: AttributeChip }) {
  const isTrue = chip.value.trim().toLowerCase() === "true";
  const data = [
    { name: "Sim", value: isTrue ? 1 : 0, fill: CHART_COLORS[0] },
    { name: "Não", value: isTrue ? 0 : 1, fill: CHART_COLORS[1] },
  ];
  const config: ChartConfig = {
    Sim: { label: "Sim", color: CHART_COLORS[0] },
    Não: { label: "Não", color: CHART_COLORS[1] },
  };

  return (
    <SectionCard title={chip.label} icon={Hash}>
      <ChartContainer config={config} className="mx-auto aspect-square max-h-[180px]">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={40}>
            {data.map((d) => <Cell key={d.name} fill={d.fill} />)}
          </Pie>
        </PieChart>
      </ChartContainer>
      <p className="text-center text-sm font-medium mt-2">{isTrue ? "Sim" : "Não"}</p>
    </SectionCard>
  );
}
