import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Metric Card",
  tags: ["data display", "kpi", "dashboard"],
  description:
    "Card de KPI com label + valor grande + subtitle opcional. Trend mapeia cor do subtitle (success/destructive/neutral).",
  pattern: "function",
  exports: ["MetricCard", "metricCardTrendVariants"],
  props: [
    { name: "label", type: "ReactNode", description: "Texto descritivo da métrica." },
    { name: "value", type: "ReactNode", description: "Valor formatado pelo consumer (BRL, %, contagem)." },
    { name: "subtitle", type: "ReactNode", description: "Linha auxiliar opcional (ex: comparativo)." },
    {
      name: "trend",
      type: '"up" | "down" | "neutral"',
      description:
        'Cor do subtitle. up = text-success, down = text-destructive, neutral = muted (default).',
    },
    {
      name: "info",
      type: "string",
      description: "Quando definido, renderiza ícone (i) com tooltip ao lado do label.",
    },
    { name: "className", type: "string", description: "Classes extras passadas pro <Card> wrapper." },
  ],
  examples: [
    {
      tab: "Básico",
      code: `<MetricCard label="MRR" value="R$ 142k" />`,
    },
    {
      tab: "Com trend",
      code: `<MetricCard label="Churn" value="2.1%" subtitle="-0.4pp vs mês anterior" trend="up" />`,
    },
    {
      tab: "Com tooltip",
      code: `<MetricCard
  label="Custo IA"
  value="R$ 12k"
  subtitle="+18% vs mês anterior"
  trend="down"
  info="Soma do custo de Anthropic + OpenAI no período."
/>`,
    },
  ],
  accessibility: [
    "info icon vira <button> com aria-label `Sobre ${label}` (quando label é string). Caller pode passar label como ReactNode — nesse caso, fallback genérico.",
    "Cores do trend usam tokens semânticos (--success/--destructive) — alinhadas com o resto do DS, contraste auditado em ambos os temas.",
    "Tooltip do info abre via Radix Tooltip — keyboard navigable (Tab + Enter/Space), fechamento por Esc, aria-describedby aplicado automaticamente no trigger.",
  ],
  dos: [
    "Use em grids de dashboards (`grid-cols-N gap-3`) — o Card já provê border/bg/rounded.",
    "Formate o `value` no caller usando Intl.NumberFormat (BRL, %, etc) — DS não impõe locale.",
    "Use `trend` pra reforçar leitura rápida do KPI (verde = melhora, vermelho = piora).",
  ],
  donts: [
    "Não use pra texto longo no subtitle — é uma linha auxiliar; abrevie ou use Tooltip via `info`.",
    "Não passe valores não-formatados (ex: 12345.6789) — formatação cabe ao caller.",
    "Não envolva MetricCard em outro <Card> — já é um Card.",
  ],
};

export default meta;
