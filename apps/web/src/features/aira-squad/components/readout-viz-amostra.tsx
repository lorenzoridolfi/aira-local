/**
 * Os gráficos da AMOSTRA no entregável (25/09, noite): os mesmos do dashboard
 * da pesquisa (`features/research/components/blocks/DemograficosBlock.tsx`,
 * `DimensionChart.tsx`), com a mesma paleta (`CHART_COLORS`), sobre a
 * distribuição genérica do contrato (`PesquisaQualiDistribuicao`) em vez do
 * chip ou do perfil da persona. É o que faz o slide "Quem respondeu" ter a
 * cara do dashboard, e não um gráfico terceiro.
 *
 * Cada gráfico é um cartão (`SectionCard` com ícone), e quem os dispõe em
 * grade é o módulo (`perfil-da-amostra`).
 */

import { useMemo, type ComponentProps } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Label, LabelList, Pie, PieChart, XAxis, YAxis } from "recharts";
import { BookOpen, Clock, Hash, Users, type LucideIcon } from "lucide-react";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@aira/ui/components/chart";
import { SectionCard } from "@aira/ui/components/section-card";
import { CHART_COLORS } from "@/features/research/lib/chart-palette";
import type { PesquisaQualiDistribuicao } from "../lib/squad-engine";
import { plural } from "../lib/readout";

interface Fatia {
  name: string;
  value: number;
  pct: number;
}

function fatias(itens: PesquisaQualiDistribuicao["itens"]): Fatia[] {
  const total = itens.reduce((s, i) => s + i.n, 0);
  return itens.map((i) => ({ name: i.rotulo, value: i.n, pct: total > 0 ? Math.round((i.n / total) * 100) : 0 }));
}

type Formatador = NonNullable<ComponentProps<typeof ChartTooltipContent>["formatter"]>;

/* Definido no módulo, não no corpo do gráfico: um componente declarado dentro
   de outro é recriado a cada render e o React o trata como um tipo novo. */
const linhaDoTooltip: Formatador = (_value, _name, item) => {
  const d = item?.payload as Fatia | undefined;
  if (!d) return null;
  return (
    <div className="flex flex-1 items-center justify-between gap-3">
      <span className="text-muted-foreground">{d.name}</span>
      <span className="font-medium tabular-nums text-foreground">
        {plural(d.value, "persona", "personas")} ({d.pct}%)
      </span>
    </div>
  );
};

function configDe(dados: Fatia[]): ChartConfig {
  const cfg: ChartConfig = {};
  dados.forEach((d, i) => {
    cfg[d.name] = { label: d.name, color: CHART_COLORS[i % CHART_COLORS.length] };
  });
  return cfg;
}

/** O ícone do cartão, pelo assunto: o dashboard usa `Users` para gênero,
    `Clock` para faixa etária, `BookOpen` para escolaridade e `Hash` para o
    resto. */
function iconeDe(titulo: string): LucideIcon {
  const t = titulo.toLowerCase();
  if (t.includes("gênero") || t.includes("genero")) return Users;
  if (t.includes("faixa") || t.includes("idade")) return Clock;
  if (t.includes("escolaridade")) return BookOpen;
  return Hash;
}

/* ── rosca (o gênero) ────────────────────────────────────────────────────── */

function TotalDaRosca({ total, viewBox }: { total: number; viewBox?: { cx?: number; cy?: number } }) {
  const cx = viewBox?.cx ?? 0;
  const cy = viewBox?.cy ?? 0;
  return (
    <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle">
      <tspan x={cx} y={cy - 4} className="fill-foreground text-2xl font-semibold tabular-nums">
        {total}
      </tspan>
      <tspan x={cx} y={cy + 16} className="fill-muted-foreground text-xs">
        total
      </tspan>
    </text>
  );
}

function Rosca({ titulo, itens }: PesquisaQualiDistribuicao) {
  const dados = useMemo(() => fatias(itens), [itens]);
  const total = dados.reduce((s, d) => s + d.value, 0);
  const config = useMemo(() => configDe(dados), [dados]);
  return (
    <SectionCard title={titulo} icon={iconeDe(titulo)}>
      <ChartContainer config={config} className="mx-auto aspect-square max-h-[220px]">
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent nameKey="name" hideLabel formatter={linhaDoTooltip} />} />
          <Pie data={dados} dataKey="value" nameKey="name" innerRadius={50} strokeWidth={2} stroke="var(--background)">
            {dados.map((d, i) => (
              <Cell key={d.name} fill={CHART_COLORS[i % CHART_COLORS.length]} />
            ))}
            <Label content={<TotalDaRosca total={total} />} />
          </Pie>
        </PieChart>
      </ChartContainer>
      <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
        {dados.map((d, i) => (
          <li key={d.name} className="flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-sm" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
            <span className="text-foreground">{d.name}</span>
            <span className="tabular-nums text-muted-foreground">
              <span className="font-medium text-foreground">{plural(d.value, "persona", "personas")}</span> ({d.pct}%)
            </span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

/* ── barras horizontais (a faixa etária, as contagens) ───────────────────── */

function Barras({ titulo, itens }: PesquisaQualiDistribuicao) {
  const dados = useMemo(() => fatias(itens), [itens]);
  const config = useMemo(() => configDe(dados), [dados]);
  return (
    <SectionCard title={titulo} icon={iconeDe(titulo)}>
      <ChartContainer config={config} className="w-full" style={{ height: Math.max(140, dados.length * 36) }}>
        <BarChart data={dados} layout="vertical" margin={{ left: 10, right: 36 }}>
          <CartesianGrid horizontal={false} strokeDasharray="3 3" />
          <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={110} tick={{ fontSize: 12 }} />
          <XAxis type="number" hide />
          <ChartTooltip content={<ChartTooltipContent nameKey="name" hideLabel formatter={linhaDoTooltip} />} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={20}>
            {dados.map((d, i) => (
              <Cell key={d.name} fill={CHART_COLORS[i % CHART_COLORS.length]} />
            ))}
            <LabelList dataKey="value" position="right" className="fill-foreground text-[11px] font-medium tabular-nums" />
          </Bar>
        </BarChart>
      </ChartContainer>
    </SectionCard>
  );
}

/* ── colunas (a escolaridade, as listas ordinais) ────────────────────────── */

function Colunas({ titulo, itens }: PesquisaQualiDistribuicao) {
  const dados = useMemo(() => fatias(itens), [itens]);
  const config = useMemo<ChartConfig>(() => ({ value: { label: "Personas", color: CHART_COLORS[1] } }), []);
  return (
    <SectionCard title={titulo} icon={iconeDe(titulo)}>
      <ChartContainer config={config} className="h-[200px] w-full">
        <BarChart data={dados} margin={{ top: 22, right: 8, left: 8, bottom: 0 }} barCategoryGap="25%">
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} interval={0} />
          <YAxis hide />
          <ChartTooltip content={<ChartTooltipContent hideLabel formatter={linhaDoTooltip} />} />
          <Bar dataKey="value" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]}>
            <LabelList dataKey="value" position="top" className="fill-foreground text-[11px] font-medium tabular-nums" />
          </Bar>
        </BarChart>
      </ChartContainer>
    </SectionCard>
  );
}

/* ── percentual (a lista com percentuais, barras de progresso) ───────────── */

function Percentual({ titulo, itens }: PesquisaQualiDistribuicao) {
  const dados = useMemo(() => [...fatias(itens)].sort((a, b) => b.value - a.value), [itens]);
  return (
    <SectionCard title={titulo} icon={iconeDe(titulo)}>
      <ul className="flex flex-col gap-3.5">
        {dados.map((d, i) => (
          <li key={d.name} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-foreground">{d.name}</span>
              <span className="text-xs tabular-nums text-muted-foreground">
                <span className="font-medium text-foreground">{plural(d.value, "persona", "personas")}</span> ({d.pct}%)
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ width: `${d.pct}%`, background: CHART_COLORS[i % CHART_COLORS.length] }} />
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

/* ── lista (presença, altura uniforme) ───────────────────────────────────── */

function Lista({ titulo, itens }: PesquisaQualiDistribuicao) {
  const dados = useMemo(
    () => itens.map((i, k) => ({ name: i.rotulo, value: 1, fill: CHART_COLORS[k % CHART_COLORS.length] })),
    [itens],
  );
  const config = useMemo<ChartConfig>(() => ({ value: { label: "Presente", color: CHART_COLORS[0] } }), []);
  return (
    <SectionCard title={titulo} icon={iconeDe(titulo)}>
      <ChartContainer config={config} className="w-full" style={{ height: Math.max(120, dados.length * 32) }}>
        <BarChart data={dados} layout="vertical" margin={{ left: 10, right: 16 }}>
          <CartesianGrid horizontal={false} strokeDasharray="3 3" />
          <YAxis dataKey="name" type="category" tickLine={false} axisLine={false} width={120} tick={{ fontSize: 12 }} />
          <XAxis type="number" hide domain={[0, 1]} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18}>
            {dados.map((d) => (
              <Cell key={d.name} fill={d.fill} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
    </SectionCard>
  );
}

/* ── escala (o intervalo, régua com extremos) ────────────────────────────── */

const MARCAS_DA_ESCALA = [0, 25, 50, 75, 100];

function Escala({ titulo, extremos }: PesquisaQualiDistribuicao) {
  return (
    <SectionCard title={titulo} icon={iconeDe(titulo)}>
      <div className="py-6">
        <div className="relative h-2 overflow-visible rounded-full bg-muted">
          <div
            className="absolute inset-0 rounded-full"
            style={{ background: `linear-gradient(to right, ${CHART_COLORS[1]}, ${CHART_COLORS[0]})` }}
          />
          {MARCAS_DA_ESCALA.map((pct) => (
            <span key={pct} className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-foreground/40" style={{ left: `${pct}%` }} />
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm font-medium">{extremos?.min}</span>
          <span className="text-sm font-medium">{extremos?.max}</span>
        </div>
      </div>
    </SectionCard>
  );
}

/** O gráfico de uma distribuição, pelo `tipo` do contrato. */
export function GraficoDaDistribuicao(d: PesquisaQualiDistribuicao) {
  switch (d.tipo) {
    case "rosca":
      return <Rosca {...d} />;
    case "colunas":
      return <Colunas {...d} />;
    case "percentual":
      return <Percentual {...d} />;
    case "lista":
      return <Lista {...d} />;
    case "escala":
      return d.extremos ? <Escala {...d} /> : null;
    default:
      return <Barras {...d} />;
  }
}
