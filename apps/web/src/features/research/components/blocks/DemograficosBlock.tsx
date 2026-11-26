import { useMemo, type ComponentProps } from "react";
import { Bar, BarChart, XAxis, YAxis, CartesianGrid, Pie, PieChart, Cell, Label, LabelList } from "recharts";
import { Users, Clock, BookOpen } from "lucide-react";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@aira/ui/components/chart";
import type { PersonaProfile } from "@/features/users/types";
import type { AttributeChip } from "@/features/review/types";
import { CHART_COLORS } from "../../lib/chart-palette";
import { SectionCard } from "@aira/ui/components/section-card";
import { CrossChartSlot } from "./CrossChartSlot";

/** Fatia de um dos três gráficos deste bloco. `pct` é pré-calculado no memo
 *  junto com os dados — assim o tooltip não precisa fechar sobre `total`. */
interface SliceDatum {
  name: string;
  value: number;
  pct: number;
}

function sharePct(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

function personaCountLabel(count: number): string {
  return `${count} ${count === 1 ? "persona" : "personas"}`;
}

/** Linha do tooltip: "<categoria>    N personas (x%)". */
function SliceTooltipRow({ name, value, pct }: SliceDatum) {
  return (
    <div className="flex flex-1 items-center justify-between gap-3">
      <span className="text-muted-foreground">{name}</span>
      <span className="text-foreground font-medium tabular-nums">
        {personaCountLabel(value)} ({pct}%)
      </span>
    </div>
  );
}

type TooltipFormatter = NonNullable<
  ComponentProps<typeof ChartTooltipContent>["formatter"]
>;

/* Definido no MÓDULO, não no corpo do DemograficosBlock: um componente
   declarado dentro de outro é recriado a cada render do pai, e o React trata a
   função nova como um TIPO novo — desmonta e remonta a subárvore. Tudo que a
   linha precisa (inclusive o percentual) vem do payload da fatia, sem closure
   sobre o escopo do pai. */
const sliceTooltipFormatter: TooltipFormatter = (_value, _name, item) => {
  const d = item?.payload as SliceDatum | undefined;
  if (!d) return null;
  return <SliceTooltipRow name={d.name} value={d.value} pct={d.pct} />;
};

/** Miolo do donut de gênero. O <Label> do recharts clona o elemento injetando
 *  `viewBox` — por isso ele entra como elemento (e não como função inline, que
 *  seria outro componente aninhado). */
function DonutTotalLabel({
  total,
  viewBox,
}: {
  total: number;
  viewBox?: { cx?: number; cy?: number };
}) {
  if (!viewBox || !("cx" in viewBox) || !("cy" in viewBox)) return null;
  return (
    <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
      <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-2xl font-bold">{total}</tspan>
      <tspan x={viewBox.cx} y={(viewBox.cy ?? 0) + 20} className="fill-muted-foreground text-xs">total</tspan>
    </text>
  );
}

interface DemograficosBlockProps {
  users: PersonaProfile[];
  chips: AttributeChip[];
}

export function DemograficosBlock({ users, chips }: DemograficosBlockProps) {
  const hasChip = (id: string) => chips.some((c) => c.id === id);
  const total = users.length;

  const genderData = useMemo<SliceDatum[]>(() => {
    const map: Record<string, number> = {};
    users.forEach((u) => { map[u.sexo] = (map[u.sexo] ?? 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({ name, value, pct: sharePct(value, users.length) }));
  }, [users]);

  const genderConfig = useMemo<ChartConfig>(() => {
    const cfg: ChartConfig = {};
    genderData.forEach((d, i) => { cfg[d.name] = { label: d.name, color: CHART_COLORS[i % CHART_COLORS.length] }; });
    return cfg;
  }, [genderData]);

  const ageData = useMemo(() => {
    const ranges: Record<string, number> = { "18–25": 0, "26–35": 0, "36–45": 0, "46–55": 0, "56+": 0 };
    users.forEach((u) => {
      if (u.idade <= 25) ranges["18–25"]++;
      else if (u.idade <= 35) ranges["26–35"]++;
      else if (u.idade <= 45) ranges["36–45"]++;
      else if (u.idade <= 55) ranges["46–55"]++;
      else ranges["56+"]++;
    });
    return Object.entries(ranges)
      .filter(([, v]) => v > 0)
      .map(([name, value], i) => ({
        name,
        value,
        pct: sharePct(value, users.length),
        fill: CHART_COLORS[i % CHART_COLORS.length],
      }));
  }, [users]);

  const ageConfig = useMemo<ChartConfig>(() => {
    const cfg: ChartConfig = {};
    ageData.forEach((d) => { cfg[d.name] = { label: d.name, color: d.fill }; });
    return cfg;
  }, [ageData]);

  const eduData = useMemo(() => {
    const map: Record<string, number> = {};
    users.forEach((u) => { map[u.escolaridade] = (map[u.escolaridade] ?? 0) + 1; });
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .map(([name, value]) => ({ name, value, pct: sharePct(value, users.length) }));
  }, [users]);

  const eduConfig = useMemo<ChartConfig>(() => ({
    value: { label: "Personas", color: CHART_COLORS[1] },
  }), []);

  return (
    <div className="flex flex-col gap-6">
      <CrossChartSlot chipIds={[]} />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {hasChip("sexo") && (
          <SectionCard title="Distribuição por Gênero" icon={Users}>
            <ChartContainer config={genderConfig} className="mx-auto aspect-square max-h-[220px]">
              <PieChart>
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      nameKey="name"
                      hideLabel
                      formatter={sliceTooltipFormatter}
                    />
                  }
                />
                <Pie data={genderData} dataKey="value" nameKey="name" innerRadius={50} strokeWidth={2} stroke="var(--background)">
                  {genderData.map((d, i) => <Cell key={d.name} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  <Label content={<DonutTotalLabel total={total} />} />
                </Pie>
              </PieChart>
            </ChartContainer>
            <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-3 text-xs">
              {genderData.map((d, i) => (
                  <li key={d.name} className="flex items-center gap-1.5">
                    <span
                      className="inline-block size-2 rounded-sm"
                      style={{ background: CHART_COLORS[i % CHART_COLORS.length] }}
                    />
                    <span className="text-foreground">{d.name}</span>
                    <span className="text-muted-foreground tabular-nums">
                      <span className="font-medium text-foreground">{personaCountLabel(d.value)}</span>
                      {" "}({d.pct}%)
                    </span>
                  </li>
              ))}
            </ul>
          </SectionCard>
        )}

        {hasChip("idade") && (
          <SectionCard title="Faixa Etária" icon={Clock}>
            <ChartContainer config={ageConfig} className="w-full" style={{ height: Math.max(140, ageData.length * 36) }}>
              <BarChart data={ageData} layout="vertical" margin={{ left: 10, right: 36 }}>
                <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={50} tick={{ fontSize: 12 }} />
                <XAxis type="number" hide />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      nameKey="name"
                      hideLabel
                      formatter={sliceTooltipFormatter}
                    />
                  }
                />
                <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={20}>
                  {ageData.map((d, i) => <Cell key={d.name} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  <LabelList
                    dataKey="value"
                    position="right"
                    className="fill-foreground text-[11px] font-medium tabular-nums"
                  />
                </Bar>
              </BarChart>
            </ChartContainer>
          </SectionCard>
        )}

        {hasChip("escolaridade") && (
          <SectionCard title="Escolaridade" icon={BookOpen}>
            <ChartContainer config={eduConfig} className="w-full h-[200px]">
              <BarChart data={eduData} margin={{ top: 22, bottom: 0 }} barCategoryGap="12%">
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={50} />
                <YAxis hide />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={sliceTooltipFormatter}
                    />
                  }
                />
                <Bar dataKey="value" fill={CHART_COLORS[1]} radius={[4, 4, 0, 0]}>
                  <LabelList
                    dataKey="value"
                    position="top"
                    className="fill-foreground text-[11px] font-medium tabular-nums"
                  />
                </Bar>
              </BarChart>
            </ChartContainer>
          </SectionCard>
        )}
      </div>
    </div>
  );
}
