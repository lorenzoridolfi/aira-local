/**
 * readout-viz — peças de visualização compartilhadas pelos entregáveis nativos.
 *
 * Os readouts das receitas (ideation, opportunity-committee, concept-ideation,
 * crisis-committee) repetiam ranking em barras, matriz de priorização, chips de
 * critérios, scatter impacto×viabilidade, verificação independente e chips de
 * experts — cada um com sua cópia. Centralizar aqui mantém a linguagem visual
 * idêntica entre receitas e faz um squad novo herdar o catálogo inteiro só
 * compondo blocos. Tipos estruturais (não os das receitas): qualquer schema que
 * tenha a forma {ideia, score, vencedora} pluga sem adaptação.
 */

import { ListOrdered, ShieldCheck, Users } from "lucide-react";
import { Treemap } from "recharts";
import { Badge } from "@aira/ui/components/badge";
import { ChartContainer, ChartTooltip } from "@aira/ui/components/chart";
import { cn } from "@/lib/utils";
import type { ReadoutMeta, ReadoutVerificacao } from "../lib/squad-engine";
import { fmtNum, has, list, num, plural, text } from "../lib/readout";
import { Avatar, Panel, Pill, Section } from "./readout-blocks";

/* ── Formas estruturais (qualquer receita com estes campos pluga direto) ── */

export interface VizCriterio {
  nome: string;
  peso: number | string;
}

export interface VizRankingItem {
  ideia: string;
  score: number | string;
  vencedora: boolean;
  impacto?: number | string;
  viabilidade?: number | string;
  /** Eixo alternativo do opportunity-committee: esforço 0-100 (plota invertido —
      menos esforço à direita — via scatterPointsEsforco). */
  esforco?: number | string;
}

export interface VizMatrizRow {
  ideia: string;
  vencedora: boolean;
  celulas: (number | string)[];
  total: number | string;
}

/** Cor categórica por índice. A MESMA cor liga a ideia no scatter, no ranking e
    na matriz — cor é informação. Tokens --cat-N do escopo .deliverable-readout
    (temáveis em index.css). A paleta tem 8 slots validados; do 9º item em
    diante o marcador degrada para NEUTRO (ciclar repetiria cores e a identidade
    visual mentiria) — o número do CatDot segue identificando. */
export function catColor(i: number): string {
  return i < 8 ? `var(--cat-${i + 1})` : "var(--muted-foreground)";
}

/** Marcador numerado na cor categórica do item — o "nó" que liga as leituras. */
export function CatDot({
  index,
  ring = false,
  className,
}: {
  index: number;
  ring?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white",
        ring && "ring-2 ring-foreground/30",
        className,
      )}
      style={{ background: catColor(index) }}
    >
      {index + 1}
    </span>
  );
}

/** Título de seção dentro de um card composto — maior que o título de card padrão. */
export function VizHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="text-base font-semibold text-foreground">{children}</h3>;
}

/* ── Ranking em barras ─────────────────────────────────────────────────────── */

/** Ranking por score (barras proporcionais). Barra só com ≥2 scores reais e
    distintos — senão vira lista ordenada limpa (a ordem é o dado confiável).
    Impacto/viabilidade (0-100) entram como microtexto quando ambos vieram e
    `showAxes` está ligado (desligue quando o scatter já mostra os eixos). */
export function RankingBars({
  ranking,
  title,
  winnerLabel,
  showAxes = true,
}: {
  ranking: VizRankingItem[];
  title: string;
  /** Rótulo do badge da vencedora (ex.: "Vencedora", "Prioritário"). */
  winnerLabel: string;
  showAxes?: boolean;
}) {
  const realScores = ranking.map((r) => num(r.score)).filter((n): n is number => n !== null);
  const showScores = realScores.length >= 2 && new Set(realScores).size >= 2;
  const max = Math.max(1, ...realScores);
  return (
    <Panel icon={ListOrdered} title={title}>
      <ol className="flex flex-col gap-3">
        {ranking.map((r, i) => {
          const score = num(r.score);
          const impacto = num(r.impacto);
          const viabilidade = num(r.viabilidade);
          return (
            <li key={`${r.ideia}-${i}`} className="flex items-center gap-3">
              {/* Sem anel no vencedor: o badge na linha já marca — dois
                  marcadores para o mesmo fato era ruído. */}
              <CatDot index={i} />
              {showScores && score !== null && (
                <div className="flex w-36 shrink-0 items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.round((score / max) * 100)}%`, background: catColor(i) }}
                    />
                  </div>
                  <span className="w-7 text-right text-[10px] tabular-nums text-muted-foreground">
                    {fmtNum(score)}
                  </span>
                </div>
              )}
              {/* title: o nome truncado continua legível no hover. */}
              <span title={text(r.ideia)} className="min-w-0 flex-1 truncate text-sm text-foreground">
                {text(r.ideia)}
                {showAxes && impacto !== null && viabilidade !== null && (
                  <span className="ml-2 text-[11px] tabular-nums text-muted-foreground">
                    impacto {fmtNum(impacto)} · viabilidade {fmtNum(viabilidade)}
                  </span>
                )}
              </span>
              {r.vencedora && (
                <Badge variant="success" size="2xs" className="shrink-0">
                  {winnerLabel}
                </Badge>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/* ── Critérios como chips ──────────────────────────────────────────────────── */

/** Critérios como chips (nome + peso) — o dado confiável da decisão quando a
    matriz numérica não veio preenchida (anti-grade-vazia). Seção plana: o
    agrupamento vem do espaçamento, não de card. */
export function CriteriaChips({ criterios, title }: { criterios: VizCriterio[]; title: string }) {
  return (
    <section className="flex flex-col gap-3">
      <VizHeading>{title}</VizHeading>
      <div className="flex flex-wrap gap-2">
        {criterios.map((c, i) => {
          const peso = num(c.peso);
          return (
            <Badge key={`${c.nome}-${i}`} variant="default">
              {text(c.nome)}
              {peso !== null && <span className="opacity-70">peso {fmtNum(peso)}</span>}
            </Badge>
          );
        })}
      </div>
    </section>
  );
}

/* ── Matriz de priorização (itens × critérios ponderados) ─────────────────── */

/* Heat das células: a COR CATEGÓRICA da linha (a mesma do bullet) é a base e a
   nota vira o grau de transparência — identidade pelo matiz, magnitude pelo
   alfa. Normalização min–max sobre a grade (a régua típica 1–5 usa pouco do
   range — normalizar contra zero deixava tudo no mesmo tom). Faixa 5–36%: teto
   baixo o bastante para o número (token de texto) seguir legível nos 2 temas.
   Exportado porque os chips de lente do card de conceito carregam AS MESMAS
   notas da linha da matriz: a mesma nota tinha de dar o mesmo tom nas duas
   leituras, e para isso min/max têm de vir do conjunto inteiro, não do card. */
export function heatBg(
  value: number | null,
  min: number,
  max: number,
  color: string,
): string | undefined {
  if (value === null || max <= min) return undefined;
  const pct = 5 + Math.round(((value - min) / (max - min)) * 31);
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`;
}

/** Grade de decisão: itens × critérios ponderados + total, com heat nas células
    (a leitura de padrão — onde cada item ganha e perde — vem antes da leitura
    número a número). A linha vencedora é marcada por peso da fonte (o fundo
    codifica magnitude, não status). `rankIndex` (opcional) casa a cor/número
    do item com o ranking por nome — sem ele, vale a ordem da matriz. Seção
    plana: o agrupamento vem do espaçamento, não de card. */
export function PriorityMatrix({
  criterios,
  matriz,
  title,
  rowLabel,
  rankIndex,
}: {
  criterios: VizCriterio[];
  matriz: VizMatrizRow[];
  title: string;
  /** Cabeçalho da primeira coluna (ex.: "Ideia", "Conceito"). */
  rowLabel: string;
  rankIndex?: Map<string | undefined, number>;
}) {
  /* Escala única para a grade inteira — as notas compartilham a mesma régua
     (tipicamente 1–5); normalizar por coluna distorceria a comparação. */
  const cellValues = matriz
    .flatMap((row) => list(row.celulas).map((c) => num(c)))
    .filter((v): v is number => v !== null);
  const maxCell = Math.max(0, ...cellValues);
  const minCell = Math.min(maxCell, ...cellValues);
  const showHeat = cellValues.length >= 4 && new Set(cellValues).size >= 2;

  const table = (
    <div className="flex flex-col gap-3">
      {/* Legenda dos critérios: o nome completo vive aqui; a coluna usa só o
          código C1…Cn — cabeçalho com nome inteiro espremia a grade (títulos em
          3+ linhas, colunas ilegíveis no A4).
          Badge NEUTRA do DS (variant default: bg-muted, sem stroke), não a
          pílula de entidade: acesa em primary, a legenda competia com o único
          acento que a seção tem para gastar — o heat da grade logo abaixo. O
          código segue destacado por PESO da fonte. A badge fica só AQUI: no
          cabeçalho da grade ela repetia seis vezes numa fileira de células
          coloridas e virava ruído (testado e descartado). */}
      <div className="flex flex-wrap gap-2">
        {criterios.map((c, i) => (
          <Badge key={`${c.nome}-${i}`} variant="default">
            <span className="font-semibold">C{i + 1}</span>
            {text(c.nome)}
            {num(c.peso) !== null && (
              <span className="opacity-70">peso {fmtNum(num(c.peso) as number)}</span>
            )}
          </Badge>
        ))}
      </div>
      <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border/60 text-left">
            <th className="min-w-[180px] py-2.5 pr-4 font-medium text-muted-foreground">
              {rowLabel}
            </th>
            {criterios.map((c, i) => (
              <th
                key={`${c.nome}-${i}`}
                title={text(c.nome) ?? undefined}
                className="px-2 py-2.5 text-center align-bottom font-medium text-muted-foreground"
              >
                <span className="block text-[11px] font-semibold leading-tight text-foreground/80">
                  C{i + 1}
                </span>
                {num(c.peso) !== null && (
                  <span className="text-[10px] font-normal text-muted-foreground">
                    ×{fmtNum(num(c.peso) as number)}
                  </span>
                )}
              </th>
            ))}
            <th className="py-2.5 pl-3 text-right font-medium text-muted-foreground">Total</th>
          </tr>
        </thead>
        <tbody>
          {matriz.map((row, ri) => {
            const idx = rankIndex?.get(text(row.ideia)) ?? ri;
            return (
              <tr key={`${row.ideia}-${ri}`} className="border-b border-border/40">
                <td className="py-2.5 pr-4">
                  <span className="flex items-center gap-2">
                    <CatDot index={idx} />
                    <span className={cn("text-foreground", row.vencedora && "font-medium")}>
                      {text(row.ideia)}
                    </span>
                  </span>
                </td>
                {criterios.map((_, ci) => {
                  const v = num(list(row.celulas)[ci]);
                  return (
                    <td key={ci} className="p-0.5 text-center">
                      <span
                        className="block rounded px-2.5 py-2 tabular-nums text-foreground/80"
                        style={
                          showHeat
                            ? { background: heatBg(v, minCell, maxCell, catColor(idx)) }
                            : undefined
                        }
                      >
                        {v !== null ? fmtNum(v) : "·"}
                      </span>
                    </td>
                  );
                })}
                <td className="py-2.5 pl-3 text-right font-medium tabular-nums text-foreground">
                  {/* Exibe o total PRÉ-SOMADO pelo motor (não recomputa das
                      células — a UI não inventa número que o painel não deu). */}
                  {num(row.total) !== null ? fmtNum(num(row.total) as number) : "·"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {showHeat && (
        <div className="mt-2.5 flex items-center justify-end gap-2 text-[10px] text-muted-foreground">
          <span>Nota menor</span>
          {/* Rampa NEUTRA: a escala é o alfa (vale para todas as linhas); a cor
              de cada linha é identidade, não magnitude. */}
          <span
            aria-hidden
            className="h-1.5 w-16 rounded-full"
            style={{
              background:
                "linear-gradient(to right, color-mix(in srgb, var(--muted-foreground) 8%, transparent), color-mix(in srgb, var(--muted-foreground) 45%, transparent))",
            }}
          />
          <span>maior</span>
        </div>
      )}
      </div>
    </div>
  );
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>{title}</VizHeading>
      {table}
    </section>
  );
}

/* ── Scatter impacto × viabilidade (quadrantes) ────────────────────────────── */

// Quadrantes da matriz: x = viabilidade (ou o eixo do consumidor), y = impacto.
// `cell` posiciona o fundo do quarto; a cor vem da semântica POSICIONAL
// (--q-*), preenchida suave via color-mix: canto superior direito é sempre o
// "bom" (verde), superior esquerdo é aposta (âmbar), inferior esquerdo é o
// fraco (rosa), inferior direito é o intermediário (azul). Os RÓTULOS são
// customizáveis por consumidor (quadrantLabels) — as cores não.
const QUADRANT_CELLS = [
  { corner: "tl", pos: "left-3 top-2", cell: "left-0 top-0", color: "var(--q-apostas)" },
  { corner: "tr", pos: "right-3 top-2", cell: "right-0 top-0", color: "var(--q-prioritarias)" },
  { corner: "bl", pos: "left-3 bottom-2", cell: "left-0 bottom-0", color: "var(--q-reavaliar)" },
  { corner: "br", pos: "right-3 bottom-2", cell: "right-0 bottom-0", color: "var(--q-ganhos)" },
] as const;

export interface QuadrantLabels {
  tl: string;
  tr: string;
  bl: string;
  br: string;
}

const DEFAULT_QUADRANTS: QuadrantLabels = {
  tl: "Apostas",
  tr: "Prioritárias",
  bl: "Reavaliar",
  br: "Ganhos rápidos",
};

export interface ScatterPoint {
  item: VizRankingItem;
  index: number;
  /** Posição no eixo x, 0-100 (semântica definida pelo extrator de pontos). */
  x: number;
  /** Impacto 0-100. */
  y: number;
  /** Valor exibido na legenda do eixo x (default: x). Permite eixo invertido —
      esforço plota como 100-esforço, mas a legenda mostra o esforço bruto. */
  xDisplay?: number;
}

/** Extrai os pontos plotáveis do ranking (impacto e viabilidade reais). */
export function scatterPoints(ranking: VizRankingItem[]): ScatterPoint[] {
  return ranking
    .map((item, index) => ({ item, index, x: num(item.viabilidade), y: num(item.impacto) }))
    .filter((p): p is ScatterPoint => p.x !== null && p.y !== null);
}

/** Pontos do opportunity-committee: eixo x = esforço INVERTIDO (menos esforço →
    direita, o quadrante "bom" continua no canto superior direito). A legenda
    mostra o esforço bruto via xDisplay. */
export function scatterPointsEsforco(ranking: VizRankingItem[]): ScatterPoint[] {
  const out: ScatterPoint[] = [];
  ranking.forEach((item, index) => {
    const esforco = num(item.esforco);
    const y = num(item.impacto);
    if (esforco === null || y === null) return;
    out.push({ item, index, x: Math.min(100, Math.max(0, 100 - esforco)), y, xDisplay: esforco });
  });
  return out;
}

function AxisBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="grid grid-cols-[64px_1fr_24px] items-center gap-3">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full" style={{ width: `${value}%`, background: color }} />
      </div>
      <span className="text-right text-[10px] text-muted-foreground">{fmtNum(value)}</span>
    </div>
  );
}

/** Scatter de quadrantes impacto×eixo-x + legenda com as notas dos eixos.
    Só faz sentido com ≥2 pontos — o consumidor decide via scatterPoints() /
    scatterPointsEsforco(). Default: eixo x = viabilidade, rótulos de quadrante
    da ideação; o comitê passa xLabel="Esforço" + rótulos próprios. */
export function ScatterMatrix({
  points,
  title,
  xLabel = "Viabilidade",
  xAxisCaption,
  quadrantLabels,
}: {
  points: ScatterPoint[];
  title: string;
  /** Nome do eixo x na legenda lateral (default "Viabilidade"). */
  xLabel?: string;
  /** Legenda sob o plano (default = xLabel). Permite indicar direção invertida
      (ex.: "← Mais esforço · Menos esforço →"). */
  xAxisCaption?: string;
  quadrantLabels?: QuadrantLabels;
}) {
  const labels = quadrantLabels ?? DEFAULT_QUADRANTS;
  return (
    <div className="flex flex-col gap-4">
      <VizHeading>{title}</VizHeading>
      {/* Legenda À ESQUERDA, plano à direita. A lista é o gêmeo textual e
          carrega o nome de cada item com as duas notas — é por ela que se sabe
          QUEM é o ponto 1. Lida primeiro, o plano vira a leitura por quadrante
          de coisas já nomeadas; na ordem inversa o leitor via sete bolinhas
          numeradas antes de saber o que qualquer número significava. Também
          alinha o começo do bloco com a margem de texto do resto da aba. */}
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        {/* Legenda com as notas dos dois eixos, na mesma cor do ponto */}
        <ol className="flex flex-col gap-3">
          {points.map(({ item, index, x, y, xDisplay }) => (
            <li key={`leg-${item.ideia}-${index}`} className="flex gap-2.5">
              <CatDot index={index} ring={item.vencedora} className="mt-0.5" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="truncate text-xs font-medium text-foreground">{text(item.ideia)}</p>
                <AxisBar label="Impacto" value={y} color={catColor(index)} />
                <AxisBar label={xLabel} value={xDisplay ?? x} color={catColor(index)} />
              </div>
            </li>
          ))}
        </ol>

        {/* Quadrante: eixo y = impacto; eixo x definido pelo consumidor */}
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-1.5">
            <span className="flex items-center text-[10px] text-muted-foreground/70 [writing-mode:vertical-rl] rotate-180">
              Impacto
            </span>
            <div
              /* Para leitor de tela o plano é uma imagem: o significado dos
                 quadrantes vai no rótulo e o detalhe por item está na legenda
                 textual ao lado (o gêmeo acessível). */
              role="img"
              aria-label={`Matriz impacto por ${xLabel.toLowerCase()} com ${plural(points.length, "item posicionado", "itens posicionados")} nos quadrantes ${labels.tr.toLowerCase()}, ${labels.tl.toLowerCase()}, ${labels.br.toLowerCase()} e ${labels.bl.toLowerCase()}. As notas por item estão na lista ao lado.`}
              className="relative h-72 flex-1 overflow-hidden rounded-xl border border-border/50 bg-muted/20"
            >
              {QUADRANT_CELLS.map((q) => (
                <div
                  key={`${q.corner}-bg`}
                  className={cn("absolute h-1/2 w-1/2", q.cell)}
                  style={{ background: `color-mix(in srgb, ${q.color} 10%, transparent)` }}
                />
              ))}
              <div className="absolute bottom-3 left-1/2 top-3 w-px border-l border-dashed border-border" />
              <div className="absolute left-3 right-3 top-1/2 h-px border-t border-dashed border-border" />
              {QUADRANT_CELLS.map((q) => (
                <span
                  key={q.corner}
                  className={cn("absolute text-[10px] font-medium", q.pos)}
                  style={{ color: `color-mix(in srgb, ${q.color} 70%, var(--muted-foreground))` }}
                >
                  {labels[q.corner]}
                </span>
              ))}
              {points.map(({ item, index, x, y }) => (
                <span
                  key={`${item.ideia}-${index}`}
                  title={text(item.ideia)}
                  className={cn(
                    "absolute flex size-6 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full text-[10px] font-semibold text-white shadow-xs",
                    item.vencedora && "ring-2 ring-foreground/40",
                  )}
                  style={{ left: `${x}%`, bottom: `${y}%`, background: catColor(index) }}
                >
                  {index + 1}
                </span>
              ))}
            </div>
          </div>
          <p className="pl-4 text-center text-[10px] text-muted-foreground/70">{xAxisCaption ?? xLabel}</p>
        </div>
      </div>
    </div>
  );
}

/* ── Verificação independente (quality-gate) ───────────────────────────────── */

export const VERDICT_BADGE: Record<
  string,
  { label: string; variant: "success" | "warning" | "error" | "secondary" }
> = {
  pass: { label: "Verificado", variant: "success" },
  "pass-com-ressalvas": { label: "Verificado com ressalvas", variant: "warning" },
  fail: { label: "Reprovado na verificação", variant: "error" },
};

export function verdictBadge(veredito: string | undefined) {
  const k = (veredito ?? "").toLowerCase();
  return VERDICT_BADGE[k] ?? null;
}

const STATUS_DOT: Record<string, string> = {
  ok: "bg-emerald-500",
  ressalva: "bg-amber-500",
  falha: "bg-destructive",
};

const SEVERITY_BADGE: Record<string, { label: string; variant: "error" | "warning" | "secondary" }> = {
  alta: { label: "Alta", variant: "error" },
  media: { label: "Média", variant: "warning" },
  baixa: { label: "Baixa", variant: "secondary" },
};

/** Parecer da verificação independente: badge de veredito, rubrica dimensão a
    dimensão (semáforo) e itens a corrigir por severidade. */
export function VerificationSection({ verificacao }: { verificacao: ReadoutVerificacao }) {
  const badge = verdictBadge(verificacao.veredito) ?? {
    label: verificacao.veredito,
    variant: "secondary" as const,
  };
  const dimensoes = list(verificacao.dimensoes).filter((d) => has(d.dimensao));
  const itens = list(verificacao.itens).filter((it) => has(it.item));
  return (
    <Section flat icon={ShieldCheck} title="Verificação independente">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={badge.variant} size="2xs" className="shrink-0">
            {badge.label}
          </Badge>
          <span className="text-xs text-muted-foreground">
            Conferido por um verificador independente, dimensão a dimensão.
          </span>
        </div>
        {dimensoes.length > 0 && (
          <ul className="flex flex-col gap-2.5">
            {dimensoes.map((d, i) => (
              <li key={`${d.dimensao}-${i}`} className="flex gap-2.5 text-sm">
                <span
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    STATUS_DOT[(d.status ?? "").toLowerCase()] ?? "bg-muted-foreground/40",
                  )}
                />
                <p className="leading-relaxed">
                  <span className="font-medium text-foreground">{text(d.dimensao)}</span>
                  {has(d.observacao) && (
                    <span className="text-muted-foreground">: {text(d.observacao)}</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
        {itens.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">O que corrigir</p>
            <ul className="flex flex-col gap-1.5">
              {itens.map((it, i) => {
                const sev = SEVERITY_BADGE[(it.severidade ?? "").toLowerCase()];
                return (
                  <li key={`${it.item}-${i}`} className="flex items-baseline gap-2 text-sm">
                    {sev && (
                      <Badge variant={sev.variant} size="2xs" className="shrink-0">
                        {sev.label}
                      </Badge>
                    )}
                    <span className="leading-relaxed text-muted-foreground">{text(it.item)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Section>
  );
}

/* ── Treemap de proporção (territórios, clusters) ──────────────────────────── */

export interface VizTreemapItem {
  /** Rótulo do tile. */
  nome: string;
  /** Magnitude que dimensiona o tile (ex.: nº de ideias do cluster). */
  count: number;
  /** Índice da cor categórica — o MESMO do item nas outras leituras. */
  index: number;
}

interface TreemapCellProps {
  /** 0 = nó raiz (a moldura do treemap) — não é um tile e não se pinta. */
  depth?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  /** Payload original do item (recharts espalha os campos do data). */
  count?: number;
  index?: number;
  catIndex?: number;
}

/** Tile do treemap: tinta SUAVE da cor categórica (bloco grande não carrega
    preenchimento saturado), gap de 2px feito pelo stroke na cor da superfície,
    e rótulo direto só quando cabe com folga — senão o tooltip assume. Texto
    sempre em tokens de texto, nunca na cor da série. */
function TreemapCell({ depth, x = 0, y = 0, width = 0, height = 0, name, count, catIndex = 0 }: TreemapCellProps) {
  if (!depth) return null; // nó raiz: pintá-lo cobriria todos os tiles
  // ~6.5px por caractere no corpo de 12px — estimativa para decidir se o rótulo cabe.
  const labelFits = !!name && width >= 16 + name.length * 6.5 && height >= 40;
  const countFits = labelFits && typeof count === "number" && height >= 58;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={6}
        fill={`color-mix(in srgb, ${catColor(catIndex)} 22%, var(--background))`}
        stroke="var(--background)"
        strokeWidth={2}
      />
      {labelFits && (
        <text x={x + 10} y={y + 20} className="fill-foreground text-xs font-medium">
          {name}
        </text>
      )}
      {countFits && (
        <text x={x + 10} y={y + 36} className="fill-muted-foreground text-[11px]">
          {plural(count as number, "ideia", "ideias")}
        </text>
      )}
    </g>
  );
}

function TreemapTooltip({
  active,
  payload,
  countWord,
}: {
  active?: boolean;
  payload?: { payload?: { name?: string; count?: number } }[];
  countWord: [string, string];
}) {
  const item = active ? payload?.[0]?.payload : undefined;
  if (!item?.name) return null;
  const n = item.count ?? 0;
  return (
    <div className="rounded-lg border border-border/60 bg-popover px-2.5 py-1.5 text-xs shadow-md">
      <p className="font-medium text-foreground">{item.name}</p>
      <p className="text-muted-foreground">{plural(n, countWord[0], countWord[1])}</p>
    </div>
  );
}

/** Mapa de proporção: área do tile proporcional à magnitude do item, cor
    categórica ligando o tile ao mesmo item nas outras leituras (cards, dots).
    Renderize apenas com ≥2 itens com contagem real — e mantenha por perto o
    gêmeo em lista/cards (o treemap dá a proporção; o detalhe fica com eles). */
export function TerritoryTreemap({
  items,
  title,
  caption,
  countWord = ["ideia", "ideias"],
}: {
  items: VizTreemapItem[];
  title: string;
  /** Linha de leitura sob o título (ex.: "Área proporcional ao nº de ideias"). */
  caption?: string;
  /** Singular/plural da unidade contada, para o tooltip. */
  countWord?: [string, string];
}) {
  const data = items
    .filter((t) => t.count > 0)
    .map((t) => ({ name: t.nome, size: t.count, count: t.count, catIndex: t.index }));
  if (data.length < 2) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <VizHeading>{title}</VizHeading>
      {caption && <p className="text-xs text-muted-foreground">{caption}</p>}
      <ChartContainer config={{}} className="mt-2 aspect-auto h-52 w-full">
        <Treemap
          data={data}
          dataKey="size"
          isAnimationActive
          animationDuration={500}
          content={<TreemapCell />}
        >
          <ChartTooltip content={<TreemapTooltip countWord={countWord} />} />
        </Treemap>
      </ChartContainer>
    </div>
  );
}

/* ── Experts da sessão ─────────────────────────────────────────────────────── */

/** Chips com avatar + nome de cada expert que participou da sessão. */
export function AgentsChips({ members }: { members: ReadoutMeta["members"] }) {
  return (
    <Section flat icon={Users} title="Experts na sessão">
      <div className="flex flex-wrap gap-2">
        {members.map((m) => (
          <Pill key={`${m.name}-${m.lens}`}>
            <Avatar name={m.name} size="sm" />
            {m.name}
          </Pill>
        ))}
      </div>
    </Section>
  );
}

/** @deprecated Use `AgentsChips`. Os readouts por receita (Ideação, Comitês,
    Concept Sprint) ainda chamam pelo nome antigo; os módulos de entregável
    trazidos com o Estúdio já chamam pelo novo. Some quando os quatro migrarem. */
export const ExpertsChips = AgentsChips;
