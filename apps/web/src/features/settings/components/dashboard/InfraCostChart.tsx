import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@aira/ui/components/chart';
import { CHART_COLORS } from '@/features/research/lib/chart-palette';
import type { InfraCostPoint } from '@/mocks/dashboard-mock-data';

const config = {
  actual: { label: 'Realizado', color: CHART_COLORS[2] },
  forecast: { label: 'Projeção', color: CHART_COLORS[2] },
} satisfies ChartConfig;

const BRL_COMPACT = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
});

interface InfraCostChartProps {
  data: InfraCostPoint[];
}

export function InfraCostChart({ data }: InfraCostChartProps) {
  // Boundary = último ponto com `actual` definido. Marca a fronteira
  // entre realizado e projeção pra ReferenceLine vertical.
  const boundary = [...data].reverse().find((d) => d.actual !== undefined)?.month;

  return (
    <ChartContainer config={config} className="h-[180px] w-full">
      <LineChart data={data} margin={{ left: 4, right: 8, top: 4, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={false}
          fontSize={10}
          tickFormatter={(v: string) => v.split('/')[0]}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          fontSize={10}
          tickFormatter={(v: number) => BRL_COMPACT.format(v)}
          width={48}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        {boundary && (
          <ReferenceLine
            x={boundary}
            stroke="var(--muted-foreground)"
            strokeDasharray="2 2"
            strokeOpacity={0.5}
          />
        )}
        <Line
          type="monotone"
          dataKey="actual"
          stroke={CHART_COLORS[2]}
          strokeWidth={2}
          dot={false}
          connectNulls={false}
        />
        <Line
          type="monotone"
          dataKey="forecast"
          stroke={CHART_COLORS[2]}
          strokeWidth={2}
          strokeDasharray="4 4"
          dot={false}
          connectNulls={false}
        />
      </LineChart>
    </ChartContainer>
  );
}
