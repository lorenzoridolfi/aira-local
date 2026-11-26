import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@aira/ui/components/chart';
import { CHART_COLORS } from '@/features/research/lib/chart-palette';
import type { MrrPoint } from '@/mocks/dashboard-mock-data';

const config = {
  value: { label: 'MRR', color: CHART_COLORS[0] },
} satisfies ChartConfig;

const BRL_COMPACT = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
});

interface MrrChartProps {
  data: MrrPoint[];
}

export function MrrChart({ data }: MrrChartProps) {
  return (
    <ChartContainer config={config} className="h-[180px] w-full">
      <AreaChart data={data} margin={{ left: 4, right: 8, top: 4, bottom: 0 }}>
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
        <Area
          type="monotone"
          dataKey="value"
          stroke={CHART_COLORS[0]}
          fill={CHART_COLORS[0]}
          fillOpacity={0.18}
          strokeWidth={2}
        />
      </AreaChart>
    </ChartContainer>
  );
}
