import { Input } from '@aira/ui/components/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@aira/ui/components/select';
import { Search } from 'lucide-react';
import type { TenantStatus } from '@/features/tenants/types';
import { toneSurface, toneSurfaceHover, toneBorder } from '@/lib/tone-class';

const PERIOD_OPTIONS = [
  { value: 'this_month', label: 'Este mês' },
  { value: 'last_month', label: 'Mês passado' },
  { value: 'last_7d', label: 'Últimos 7 dias' },
  { value: 'last_30d', label: 'Últimos 30 dias' },
] as const;

const STATUS_OPTIONS: { value: TenantStatus; label: string }[] = [
  { value: 'ativo', label: 'Ativo' },
  { value: 'trial', label: 'Trial' },
  { value: 'pausado', label: 'Pausado' },
];

export type Period = typeof PERIOD_OPTIONS[number]['value'];

export interface UsageFiltersValue {
  period: Period;
  status: TenantStatus | 'all';
  /** Quando true, filtra apenas clientes com sinais de problema:
   *  pausado por inadimplência, jobs falhando, ou margem negativa fora de trial. */
  onlyIssues: boolean;
  search: string;
}

interface UsageFiltersProps {
  value: UsageFiltersValue;
  onChange: (next: UsageFiltersValue) => void;
}

// Ghost trigger: sem borda/background, hover sutil. Altura xs (h-7).
// w-auto sobrescreve o w-full default do SelectTrigger pra triggers caberem
// inline numa linha só com o search bar.
const GHOST_TRIGGER =
  'w-auto h-7 border-transparent bg-transparent shadow-none hover:bg-accent/10 hover:border-transparent dark:hover:bg-accent/20 focus-visible:ring-0 focus-visible:border-transparent text-xs gap-1.5 px-2';

export function UsageFilters({ value, onChange }: UsageFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <div className="relative">
        <Search className="absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
        <Input
          value={value.search}
          onChange={(e) => onChange({ ...value, search: e.target.value })}
          placeholder="Buscar cliente"
          className="h-7 pl-7 w-[200px] text-xs"
        />
      </div>

      <Select value={value.period} onValueChange={(v) => onChange({ ...value, period: v as Period })}>
        <SelectTrigger size="sm" className={`ml-auto ${GHOST_TRIGGER}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PERIOD_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={value.status}
        onValueChange={(v) => onChange({ ...value, status: v as UsageFiltersValue['status'] })}
      >
        <SelectTrigger size="sm" className={GHOST_TRIGGER}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos os status</SelectItem>
          {STATUS_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <button
        type="button"
        onClick={() => onChange({ ...value, onlyIssues: !value.onlyIssues })}
        className={`inline-flex items-center gap-1.5 rounded-md px-2 h-7 text-xs transition-colors outline-none border ${
          value.onlyIssues
            ? `${toneSurface.destructive} ${toneBorder.destructive} ${toneSurfaceHover.destructive}`
            : 'bg-transparent text-muted-foreground border-transparent hover:bg-accent/10 hover:text-accent-foreground'
        }`}
        aria-pressed={value.onlyIssues}
      >
        Com problema
      </button>
    </div>
  );
}
