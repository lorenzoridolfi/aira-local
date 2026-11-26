import { TrendingUp, BarChart3, Server } from 'lucide-react';
import { MetricCard } from "@aira/ui/components/metric-card";
import { SectionCard } from "@aira/ui/components/section-card";
import { Skeleton } from "@aira/ui/components/skeleton";
import { MrrChart } from './MrrChart';
import { AiCostChart } from './AiCostChart';
import { InfraCostChart } from './InfraCostChart';
import { useAdminDashboard } from '@/features/admin/hooks/use-admin-dashboard';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

const METRIC_SKELETON_KEYS = Array.from({ length: 4 }, (_, i) => `metric-skeleton-${i}`);

export function AdminDashboard() {
  const { data, error } = useAdminDashboard().useData();

  if (error) {
    return <div className="text-sm text-destructive">Não foi possível carregar o dashboard.</div>;
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-live="polite">
        <span className="sr-only">Carregando painel</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {METRIC_SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-24 rounded-lg" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Skeleton className="h-64 rounded-lg" />
          <Skeleton className="h-64 rounded-lg" />
        </div>
        <Skeleton className="h-64 rounded-lg" />
      </div>
    );
  }

  const { kpis, mrr, ai, infra } = data;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="Margem"
          value={BRL.format(kpis.margin_brl)}
          subtitle={`${kpis.margin_pct.toFixed(1)}%`}
          info="MRR menos Custo de IA. Não considera infraestrutura, salários ou outros custos operacionais — só o gross margin sobre o gasto direto com modelos."
        />
        <MetricCard
          label="Custo de IA"
          value={BRL.format(kpis.ai_cost_brl)}
          subtitle={`${kpis.ai_cost_pct_of_mrr.toFixed(1)}% do MRR`}
          info="Total gasto com provedores de modelos (OpenAI, Anthropic, Google) no mês corrente, somando todos os clientes. Comparação % indica quanto da receita mensal foi consumida em IA."
        />
        <MetricCard
          label="MRR"
          value={BRL.format(kpis.mrr_brl)}
          subtitle={`${kpis.mrr_change_pct > 0 ? '+' : ''}${kpis.mrr_change_pct}% vs mês anterior`}
          trend={kpis.mrr_change_pct >= 0 ? 'up' : 'down'}
          info="Monthly Recurring Revenue — receita recorrente mensal somando todos os clientes ativos. Não inclui faturas pontuais nem contratos anuais. Mostra também a variação % vs. mês anterior."
        />
        <MetricCard
          label="Clientes ativos"
          value={String(kpis.active_clients)}
          subtitle={`${kpis.trial_clients} em trial · ${kpis.paused_clients} pausado${kpis.paused_clients === 1 ? '' : 's'}`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <SectionCard title="MRR (12 meses)" icon={TrendingUp}>
          <MrrChart data={mrr} />
        </SectionCard>
        <SectionCard title="Consumo de IA (mês corrente)" icon={BarChart3}>
          <AiCostChart data={ai} />
        </SectionCard>
      </div>

      <SectionCard title="Custo de infra (realizado vs projeção)" icon={Server}>
        <InfraCostChart data={infra} />
      </SectionCard>
    </div>
  );
}
