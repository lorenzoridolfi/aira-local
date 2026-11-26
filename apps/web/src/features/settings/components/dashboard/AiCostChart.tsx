import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@aira/ui/components/chart';
import { CHART_COLORS } from '@/features/research/lib/chart-palette';
import type { AiCostPoint } from '@/mocks/dashboard-mock-data';

const config = {
  value: { label: 'Custo IA', color: CHART_COLORS[1] },
} satisfies ChartConfig;

const BRL_COMPACT = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
});

function dayOfMonth(iso: string): string {
  return iso.slice(8, 10);
}

interface AiCostChartProps {
  data: AiCostPoint[];
}

export function AiCostChart({ data }: AiCostChartProps) {
  const xData = data.map((d) => ({ ...d, day: dayOfMonth(d.date) }));
  return (
    <ChartContainer config={config} className="h-[180px] w-full">
      <BarChart data={xData} margin={{ left: 4, right: 8, top: 4, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={10} interval={3} />
        <YAxis
          tickLine={false}
          axisLine={false}
          fontSize={10}
          tickFormatter={(v: number) => BRL_COMPACT.format(v)}
          width={48}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="value" fill={CHART_COLORS[1]} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartContainer>
  );
}
