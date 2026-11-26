import { useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@aira/ui/components/avatar';
import { Badge } from '@aira/ui/components/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@aira/ui/components/tooltip';
import { ChevronUp, ChevronDown, ChevronsUpDown, ChevronRight, ArrowUpRight, AlertTriangle } from 'lucide-react';
import type { Plan } from '@/features/settings/lib/plans-services-storage';
import type { TenantUsageListRow, PaymentStatus } from '@/features/admin/types/tenant-usage';
import { toneText } from '@/lib/tone-class';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const NUM = new Intl.NumberFormat('pt-BR');
const DATE = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });

// Pausado é tone neutro nesta tabela — aqui é triagem geral; quem quiser
// detalhar inadimplência abre o drill-in (lá tem reason + alerta).
type PlanBadgeVariant = 'success' | 'info' | 'default';
function planBadgeVariant(row: TenantUsageListRow): PlanBadgeVariant {
  if (row.status === 'ativo') return 'success';
  if (row.status === 'trial') return 'info';
  return 'default';
}

/**
 * Label do badge "Plano": para ativo, mostra o título customizável do plano
 * (definido em Planos & serviços); pra trial/pausado, mostra o estado.
 */
function planBadgeLabel(row: TenantUsageListRow, plans: Plan[]): string {
  if (row.status === 'ativo') {
    const plan = plans.find((p) => p.id === row.plan_id);
    return (plan?.title ?? row.plan_id).toLowerCase();
  }
  return row.status; // 'trial' | 'pausado'
}

type PaymentBadgeVariant = 'success' | 'warning' | 'error' | 'info';
const PAYMENT_BADGE: Record<PaymentStatus, { label: string; variant: PaymentBadgeVariant }> = {
  ok: { label: 'em dia', variant: 'success' },
  pending: { label: 'pendente', variant: 'warning' },
  overdue: { label: 'em atraso', variant: 'error' },
  card_declined: { label: 'cartão recusado', variant: 'error' },
  trial: { label: 'trial', variant: 'info' },
};

// Apenas Health, Custo IA e Margem são sortable — outras colunas são read-only
// (Cliente/Status/Membros/MRR não fazem sentido como vetor de triagem).
type SortKey = 'health_score' | 'ai_cost_brl' | 'margin_brl';

function tenantInitials(name: string): string {
  return name.split(/\s+/).map((p) => p[0] ?? '').slice(0, 2).join('').toUpperCase();
}

function healthClass(score: number): string {
  if (score >= 80) return toneText.success;
  if (score >= 50) return toneText.warning;
  return toneText.destructive;
}

// Affordance consistente em todas as colunas: chevrons-up-down em cinza
// pra colunas inativas; chevron-up/chevron-down sólido na coluna ativa.
// Declarado no módulo (e não dentro do UsageTable): componente aninhado é
// recriado a cada render do pai — o React vê um tipo novo e remonta o ícone.
// `sort`/`dir` chegam por prop, sem closure sobre o escopo do pai.
function SortIcon({ k, sort, dir }: { k: SortKey; sort?: SortKey; dir: 'asc' | 'desc' }) {
  if (k !== sort) return <ChevronsUpDown className="size-3 inline opacity-40" />;
  return dir === 'asc' ? <ChevronUp className="size-3 inline" /> : <ChevronDown className="size-3 inline" />;
}

interface UsageTableProps {
  rows: TenantUsageListRow[];
  plans: Plan[];
  onRowClick: (tenantId: string) => void;
  /** Coluna ordenada no servidor (undefined = sem ordenação explícita). */
  sort?: SortKey;
  /** Direção da ordenação server-side. */
  dir: 'asc' | 'desc';
  /** Dispara nova ordenação server-side. O container reseta a página. */
  onSortChange: (key: SortKey) => void;
}

export function UsageTable({ rows, plans, onRowClick, sort, dir, onSortChange }: UsageTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const toggleExpanded = (id: string) => {
    setExpandedId(expandedId === id ? null : id);
  };

  // Cliente recebe largura maior pra acomodar nomes longos; outras colunas
  // ficam compactas. Sortable apenas em Health, Custo IA e Margem.
  interface ColDef {
    key: string;
    label: string;
    align?: 'right';
    sortKey?: SortKey;
    widthClass?: string;
  }
  const cols: ColDef[] = [
    { key: 'tenant_name', label: 'Cliente', widthClass: 'w-[34%]' },
    { key: 'plan', label: 'Plano', widthClass: 'w-[85px]' },
    { key: 'members_used', label: 'Membros', align: 'right', widthClass: 'w-[70px]' },
    { key: 'health_score', label: 'Health', align: 'right', sortKey: 'health_score', widthClass: 'w-[80px]' },
    { key: 'ai_cost_brl', label: 'Custo IA', align: 'right', sortKey: 'ai_cost_brl', widthClass: 'w-[140px]' },
    { key: 'margin_brl', label: 'Margem', align: 'right', sortKey: 'margin_brl', widthClass: 'w-[140px]' },
  ];
  const totalCols = cols.length + 2; // + chevron column + open-tenant action column

  // Totais agregados para tfoot — sinais operacionais (custo + margem).
  // MRR é estratégico e fica no Dashboard, não aqui.
  const totals = rows.reduce(
    (acc, r) => ({
      ai_cost: acc.ai_cost + r.ai_cost_brl,
      margin: acc.margin + r.margin_brl,
    }),
    { ai_cost: 0, margin: 0 },
  );

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/30 text-xs">
            <th className="w-8 px-2 py-2"></th>
            {cols.map((c) => {
              const sortable = c.sortKey !== undefined;
              return (
                <th
                  key={c.key}
                  onClick={sortable ? () => onSortChange(c.sortKey!) : undefined}
                  className={`font-medium text-muted-foreground px-3 py-2 select-none ${
                    c.align === 'right' ? 'text-right' : 'text-left'
                  } ${c.widthClass ?? ''} ${sortable ? 'cursor-pointer hover:text-foreground' : ''}`}
                >
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    {c.label}
                    {sortable && <SortIcon k={c.sortKey!} sort={sort} dir={dir} />}
                  </span>
                </th>
              );
            })}
            {/* Coluna de ação por linha (abrir drill-in do cliente) — sem header.
                Sem `aria-hidden`: esconder uma célula de cabeçalho quebra a
                contagem de colunas anunciada pelo leitor de tela — o <th> do
                chevron, no topo desta mesma <tr>, já é só vazio. */}
            <th className="w-10 px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isOpen = expandedId === r.tenant_id;
            return (
              <RowFragment
                key={r.tenant_id}
                row={r}
                plans={plans}
                isOpen={isOpen}
                totalCols={totalCols}
                onToggle={() => toggleExpanded(r.tenant_id)}
                onOpenDetails={() => onRowClick(r.tenant_id)}
              />
            );
          })}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr className="border-t border-border bg-muted/30 text-xs font-medium">
              <td className="w-8 px-2 py-2" />
              <td className="px-3 py-2 text-muted-foreground">Total (página)</td>
              <td className="px-3 py-2" />
              <td className="px-3 py-2" />
              <td className="px-3 py-2" />
              <td className="px-3 py-2 text-right tabular-nums">{BRL.format(totals.ai_cost)}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${totals.margin < 0 ? toneText.destructive : ''}`}>
                {BRL.format(totals.margin)}
              </td>
              <td className="w-10 px-2 py-2" />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

interface RowFragmentProps {
  row: TenantUsageListRow;
  plans: Plan[];
  isOpen: boolean;
  totalCols: number;
  onToggle: () => void;
  onOpenDetails: () => void;
}

function RowFragment({ row, plans, isOpen, totalCols, onToggle, onOpenDetails }: RowFragmentProps) {
  return (
    <>
      <tr
        onClick={onToggle}
        className={`border-b border-border last:border-0 cursor-pointer transition-colors ${isOpen ? 'bg-accent/10' : 'bg-card hover:bg-accent/10'}`}
      >
        <td className="w-8 px-2 py-2 text-muted-foreground">
          <ChevronRight className={`size-3.5 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
        </td>
        <td className="px-3 py-2">
          <div className="flex items-center gap-2">
            <Avatar className="size-6">
              {row.avatar_url && <AvatarImage src={row.avatar_url} alt={row.tenant_name} />}
              <AvatarFallback className="text-[9px] bg-muted-foreground/30 text-foreground">
                {tenantInitials(row.tenant_name)}
              </AvatarFallback>
            </Avatar>
            <span>{row.tenant_name}</span>
          </div>
        </td>
        <td className="px-3 py-2">
          <Badge variant={planBadgeVariant(row)}>{planBadgeLabel(row, plans)}</Badge>
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{row.members_used}/{row.seats_limit}</td>
        <td className={`px-3 py-2 text-right tabular-nums ${healthClass(row.health_score)}`}>
          {row.health_score}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{BRL.format(row.ai_cost_brl)}</td>
        <td className={`px-3 py-2 text-right tabular-nums ${row.margin_brl < 0 ? toneText.destructive : ''}`}>
          <span className="inline-flex items-center justify-end gap-1">
            {/* Margem negativa é alerta apenas fora de trial.
                Trial sem MRR é esperado ter margem negativa. */}
            {row.margin_brl < 0 && row.status !== 'trial' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <AlertTriangle className={`size-3.5 ${toneText.destructive}`} />
                </TooltipTrigger>
                <TooltipContent side="top">Margem negativa fora de trial</TooltipContent>
              </Tooltip>
            )}
            {BRL.format(row.margin_brl)}
          </span>
        </td>
        {/* Atalho pra drill-in do cliente. stopPropagation evita que o
            clique no botão dispare o toggle do accordion (handler no <tr>). */}
        <td className="w-10 px-2 py-2 text-right">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetails();
                }}
                aria-label={`Abrir ${row.tenant_name}`}
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/10 hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <ArrowUpRight className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">Abrir cliente</TooltipContent>
          </Tooltip>
        </td>
      </tr>
      {isOpen && (
        <tr className="border-b border-border last:border-0 bg-muted/20">
          <td colSpan={totalCols} className="px-6 py-4">
            <ExpandedDetails row={row} />
          </td>
        </tr>
      )}
    </>
  );
}

function ExpandedDetails({ row }: { row: TenantUsageListRow }) {
  const payment = PAYMENT_BADGE[row.payment_status];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-x-6 gap-y-3">
        <Stat label="Tokens consumidos" value={NUM.format(row.ai_tokens_consumed)} />
        <Stat label="Storage" value={`${row.storage_used_gb.toFixed(1)} / ${row.storage_limit_gb} GB`} />
        <Stat
          label="Pagamento"
          value={<Badge variant={payment.variant}>{payment.label}</Badge>}
        />
        <Stat
          label="Próxima renovação"
          value={row.next_renewal_at ? DATE.format(new Date(row.next_renewal_at)) : '—'}
        />
        <Stat
          label="Health score"
          value={
            <span className={`tabular-nums ${healthClass(row.health_score)}`}>{row.health_score}</span>
          }
        />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <span className="text-sm text-foreground">{value}</span>
    </div>
  );
}
