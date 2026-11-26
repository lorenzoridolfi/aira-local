import { Card } from '@aira/ui/components/card';
import { Tooltip, TooltipContent, TooltipTrigger } from '@aira/ui/components/tooltip';

export interface Kpi {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'destructive' | 'warning';
}

interface KpiStripProps {
  kpis: Kpi[];
  /** Colunas em desktop. Default 4. */
  columns?: 2 | 3 | 4;
}

const TONE_CLASS: Record<NonNullable<Kpi['tone']>, string> = {
  default: 'text-foreground',
  // amber-* mantido até `--warning` light ser reduzido pra L≈55% no DS.
  warning: 'text-amber-600 dark:text-amber-400',
  destructive: 'text-destructive',
};

const COLS_CLASS: Record<NonNullable<KpiStripProps['columns']>, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
};

// Strip horizontal de KPIs com tooltip de detalhe.
// Layout puro — caller decide os indicadores e o tom de cada um.
export function KpiStrip({ kpis, columns = 4 }: KpiStripProps) {
  return (
    <div className={`grid ${COLS_CLASS[columns]} gap-3`}>
      {kpis.map((k) => {
        const cls = TONE_CLASS[k.tone ?? 'default'];
        return (
          <Tooltip key={k.label}>
            <TooltipTrigger asChild>
              <Card className="rounded-md gap-0.5 px-3 py-2">
                <span className="text-[10px] text-muted-foreground">{k.label}</span>
                <span className={`text-base font-semibold tabular-nums ${cls}`}>{k.value}</span>
              </Card>
            </TooltipTrigger>
            {k.hint && <TooltipContent side="bottom">{k.hint}</TooltipContent>}
          </Tooltip>
        );
      })}
    </div>
  );
}
