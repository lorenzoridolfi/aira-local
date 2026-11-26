/**
 * Onde ganha e perde, em gráfico (09/10): o mapa do Brasil por região e um
 * cartão por achado, cada um com o gráfico que prova a frase. Nasceu na leitura
 * do canal e proposta, mas as peças dizem a forma e não o domínio: qualquer
 * entregável que leia uma carteira por região, por porte ou por ramo usa o
 * mesmo mapa e os mesmos seis tipos de gráfico (`GraficoDoAchado`).
 *
 * O gráfico fala sozinho (usuário, 09/10: "charts devem ser mais visuais,
 * exclua textos desnecessários"). Nada de frase explicando a leitura; a
 * hierarquia é de peso: o número que importa é grande e forte, o rótulo é leve
 * e pequeno, e a marca é grossa o bastante para ser vista antes do texto.
 *
 * Cor é informação e segue a entidade: o motor diz a cor de cada série
 * (`azul`, `teal`, `violeta`, `ambar`, `neutro`) e a mesma coisa leva a mesma
 * cor no documento inteiro. As cores são os tokens categóricos do entregável
 * (`--cat-N`, `index.css`), que já têm a variação do tema escuro; o mapa é uma
 * rampa de uma cor só (`--cat-6`) misturada ao fundo, mais escura para o pior.
 * Nenhuma cor literal: a régua do DS vale aqui como em toda tela.
 *
 * A geometria dos estados vem de `@svg-maps/brazil` (CC BY 4.0), com o crédito
 * em `lib/brasil-estados.json`.
 */

import { useState } from "react";
import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";
import { cn } from "@/lib/utils";
import { has, list, num, text } from "../lib/readout";
import type {
  AchadoEmGrafico,
  CanalData,
  CorDoGrafico,
  GraficoDoAchado,
  MapaPorRegiao,
  RegiaoDoBrasil,
} from "../lib/squad-engine";
import geometria from "../lib/brasil-estados.json";
import { modulo } from "./types";

type Dados = CanalData;

/* ── cor ──────────────────────────────────────────────────────────────────── */

const COR: Record<CorDoGrafico, string> = {
  azul: "var(--cat-6)",
  teal: "var(--cat-1)",
  violeta: "var(--cat-8)",
  ambar: "var(--cat-2)",
  neutro: "color-mix(in oklch, var(--muted-foreground) 30%, var(--background))",
};

function cor(c: CorDoGrafico | undefined): string {
  return COR[c ?? "neutro"] ?? COR.neutro;
}

/** A rampa do mapa: cinco passos de `--cat-6` sobre o fundo, do melhor ao pior. */
const RAMPA = [16, 32, 52, 74, 100].map((p) => `color-mix(in oklch, var(--cat-6) ${p}%, var(--background))`);

/** O trilho sob a barra: o comprimento inteiro, quase invisível, para a barra
    ser lida contra o seu máximo e não contra o vazio. */
const TRILHO = "color-mix(in oklch, var(--muted-foreground) 10%, var(--background))";

/* ── número ───────────────────────────────────────────────────────────────── */

const UMA_CASA = { minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;

function formatar(v: number, formato: "variacao" | "percentual" | undefined): string {
  if (formato === "variacao") {
    const sinal = v > 0 ? "+" : v < 0 ? "−" : "";
    return `${sinal}${Math.abs(v).toLocaleString("pt-BR", UMA_CASA)}%`;
  }
  const casas = Number.isInteger(v) ? 0 : 1;
  return `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
}

/** Posição de `v` entre `min` e `max`, em %, presa entre 0 e 100. */
function pos(v: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100));
}

/* ── mapa por região ──────────────────────────────────────────────────────── */

const REGIOES: { id: RegiaoDoBrasil; nome: string }[] = [
  { id: "SE", nome: "Sudeste" },
  { id: "S", nome: "Sul" },
  { id: "NE", nome: "Nordeste" },
  { id: "CO", nome: "Centro-Oeste" },
  { id: "N", nome: "Norte" },
];

interface Geometria {
  viewBox: string;
  estados: { uf: string; nome: string; regiao: RegiaoDoBrasil; d: string }[];
  centros: Record<RegiaoDoBrasil, [number, number]>;
}

const GEO = geometria as unknown as Geometria;

export function MapaDoBrasilPorRegiao({ mapa }: { mapa: MapaPorRegiao }) {
  const [indice, setIndice] = useState(0);
  const [foco, setFoco] = useState<RegiaoDoBrasil | null>(null);
  const metrica = mapa.metricas[indice] ?? mapa.metricas[0];
  const presentes = REGIOES.filter((r) => num(metrica.valores[r.id]) !== null);
  const valores = presentes.map((r) => metrica.valores[r.id] as number);
  const max = Math.max(...valores);
  const min = Math.min(...valores);
  const menorEhMelhor = metrica.melhor === "menor";
  const melhor = menorEhMelhor ? min : max;
  const pior = menorEhMelhor ? max : min;
  /** Cor da região pela métrica: o pior é o passo mais escuro. */
  const corDa = (v: number | undefined) => {
    if (v === undefined || max === min) return RAMPA[0];
    const t = Math.abs(melhor - v) / Math.abs(melhor - pior);
    return RAMPA[Math.round(t * (RAMPA.length - 1))];
  };
  const ranking = [...presentes].sort((a, b) => {
    const va = metrica.valores[a.id] as number;
    const vb = metrica.valores[b.id] as number;
    return menorEhMelhor ? vb - va : va - vb;
  });
  const maiorBolha = Math.max(...REGIOES.map((r) => num(mapa.bolha.valores[r.id]) ?? 0), 1);
  const aberta = foco ?? ranking[0]?.id ?? "SE";
  const regiaoAberta = REGIOES.find((r) => r.id === aberta);
  const totalBolha = REGIOES.reduce((s, r) => s + (num(mapa.bolha.valores[r.id]) ?? 0), 0);
  const escalaDoRanking = Math.max(...valores.map(Math.abs), 1);
  const bolhaAberta = num(mapa.bolha.valores[aberta]);

  return (
    <section className="flex flex-wrap overflow-hidden rounded-xl border border-border/60 bg-card">
      <div className="flex min-w-0 flex-[999_1_32rem] flex-col gap-5 border-border/60 p-6 md:border-r">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-h5 font-semibold text-foreground">{mapa.titulo ?? mapa.bolha.rotulo}</h3>
          {mapa.metricas.length > 1 && (
            <ToggleGroup
              type="single"
              variant="outline"
              size="xs"
              aria-label="O que a cor da região mostra"
              value={String(indice)}
              onValueChange={(v) => {
                if (v !== "") setIndice(Number(v));
              }}
              className="flex-wrap"
            >
              {mapa.metricas.map((m, i) => (
                <ToggleGroupItem key={m.rotulo} value={String(i)}>
                  <span>{m.rotulo}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
        </div>

        <svg
          viewBox={GEO.viewBox}
          role="img"
          aria-label={`Mapa do Brasil por região: ${mapa.bolha.rotulo.toLowerCase()} e ${metrica.rotulo.toLowerCase()}.`}
          onMouseLeave={() => setFoco(null)}
          className="mx-auto block h-auto w-full max-w-[36rem] overflow-visible"
        >
          {GEO.estados.map((e) => {
            const apagado = foco !== null && foco !== e.regiao;
            return (
              <path
                key={e.uf}
                d={e.d}
                onMouseEnter={() => setFoco(e.regiao)}
                className="transition-opacity duration-150"
                style={{
                  fill: corDa(metrica.valores[e.regiao]),
                  stroke: "var(--background)",
                  strokeWidth: foco === e.regiao ? 1.6 : 0.8,
                  strokeLinejoin: "round",
                  opacity: apagado ? 0.45 : 1,
                }}
              >
                <title>{e.nome}</title>
              </path>
            );
          })}
          {REGIOES.map((r) => {
            const v = num(mapa.bolha.valores[r.id]);
            if (v === null) return null;
            const [cx, cy] = GEO.centros[r.id];
            const raio = Math.max(14, 50 * Math.sqrt(v / maiorBolha));
            return (
              <g key={r.id} onMouseEnter={() => setFoco(r.id)}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={raio}
                  style={{
                    fill: "var(--foreground)",
                    fillOpacity: foco !== null && foco !== r.id ? 0.55 : 0.92,
                    stroke: "var(--background)",
                    strokeWidth: 2,
                  }}
                />
                <text
                  x={cx}
                  y={cy}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none text-[16px] font-bold tabular-nums"
                  style={{ fill: "var(--background)" }}
                >
                  {(v / 1000).toLocaleString("pt-BR", UMA_CASA)}
                </text>
                <text
                  x={cx}
                  y={cy + raio + 16}
                  textAnchor="middle"
                  className="pointer-events-none text-[13px] font-normal"
                  style={{
                    fill: "var(--muted-foreground)",
                    paintOrder: "stroke",
                    stroke: "var(--background)",
                    strokeWidth: 4,
                    strokeLinejoin: "round",
                  }}
                >
                  {r.nome}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="flex flex-wrap items-center justify-between gap-4 text-caption text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="font-semibold tabular-nums text-foreground">{formatar(melhor, metrica.formato)}</span>
            <span aria-hidden="true" className="flex gap-0.5">
              {RAMPA.map((c) => (
                <span key={c} className="h-2.5 w-7 rounded-sm" style={{ background: c }} />
              ))}
            </span>
            <span className="font-semibold tabular-nums text-foreground">{formatar(pior, metrica.formato)}</span>
          </div>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-full" style={{ background: "var(--foreground)" }} />
            em mil
          </span>
        </div>
      </div>

      <aside className="flex min-w-0 flex-[1_1_18rem] flex-col gap-6 bg-muted/30 p-6">
        <div className="flex flex-col gap-0.5">
          {ranking.map((r) => {
            const v = metrica.valores[r.id] as number;
            const largura = Math.max(2, (Math.abs(v) / escalaDoRanking) * 100);
            const ativa = aberta === r.id;
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={ativa}
                onMouseEnter={() => setFoco(r.id)}
                onFocus={() => setFoco(r.id)}
                onClick={() => setFoco(r.id)}
                className={cn(
                  "grid min-h-11 w-full grid-cols-[6rem_minmax(0,1fr)_4rem] items-center gap-3 rounded-md px-2.5 text-left outline-none transition-colors hover:bg-accent/10 focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  ativa && "bg-accent/10",
                )}
              >
                <span className={cn("text-small", ativa ? "font-semibold text-foreground" : "font-normal text-muted-foreground")}>
                  {r.nome}
                </span>
                <span aria-hidden="true" className="flex h-3 items-center">
                  <span className="h-3 rounded-r-full" style={{ width: `${largura}%`, background: corDa(v) }} />
                </span>
                <span className="text-right text-body font-semibold tabular-nums text-foreground">
                  {formatar(v, metrica.formato)}
                </span>
              </button>
            );
          })}
        </div>

        {regiaoAberta && (
          <div className="flex flex-col gap-4 border-t border-border/60 pt-5">
            <div className="flex flex-col gap-1">
              <span className="text-caption font-medium text-muted-foreground">{regiaoAberta.nome}</span>
              {bolhaAberta !== null && (
                <span className="flex items-baseline gap-2">
                  <span className="text-h2 font-semibold leading-none tracking-tight tabular-nums text-foreground">
                    {bolhaAberta.toLocaleString("pt-BR")}
                  </span>
                  <span className="text-small font-normal text-muted-foreground">
                    {mapa.bolha.rotulo.toLowerCase()}
                    {totalBolha > 0 && ` · ${Math.round((bolhaAberta / totalBolha) * 100)}%`}
                  </span>
                </span>
              )}
            </div>
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2.5">
              {mapa.metricas.map((m) =>
                num(m.valores[aberta]) === null ? null : (
                  <div key={m.rotulo} className="contents">
                    <dt className="text-small font-normal text-muted-foreground">{m.rotulo}</dt>
                    <dd className="text-right text-small font-semibold tabular-nums text-foreground">
                      {formatar(m.valores[aberta] as number, m.formato)}
                    </dd>
                  </div>
                ),
              )}
              {list(mapa.detalhes).map((d) =>
                has(d.valores[aberta]) ? (
                  <div key={d.rotulo} className="contents">
                    <dt className="text-small font-normal text-muted-foreground">{d.rotulo}</dt>
                    <dd className="text-right text-small font-semibold tabular-nums text-foreground">{d.valores[aberta]}</dd>
                  </div>
                ) : null,
              )}
            </dl>
          </div>
        )}
        {has(mapa.fonte) && <p className="mt-auto text-tiny text-muted-foreground">{mapa.fonte}</p>}
      </aside>
    </section>
  );
}

/** Mapa válido: alguma métrica com valor em ao menos duas regiões. */
function mapaValido(m: MapaPorRegiao | undefined): MapaPorRegiao | null {
  if (!m || !m.bolha || !has(m.bolha.rotulo)) return null;
  const metricas = list(m.metricas).filter(
    (x) => has(x.rotulo) && x.valores && REGIOES.filter((r) => num(x.valores[r.id]) !== null).length >= 2,
  );
  return metricas.length > 0 ? { ...m, metricas } : null;
}

export const mapaPorRegiao = modulo<Dados, { mapa: MapaPorRegiao }>({
  rotulo: "Mapa por região",
  secao: "mapa_por_regiao",
  aba: "posicao",
  componente: MapaDoBrasilPorRegiao,
  adapter: ({ limpo }) => {
    const mapa = mapaValido(limpo.mapa_por_regiao);
    return mapa ? { mapa } : null;
  },
});

/* ── os gráficos de um achado ─────────────────────────────────────────────── */

/** O rótulo do gráfico: pequeno e leve, para não competir com o número. */
function Rotulo({ children }: { children?: string }) {
  return has(children) ? <span className="text-caption font-normal text-muted-foreground">{children}</span> : null;
}

/** O rótulo de uma linha: o destaque em peso médio, o resto leve. */
function nomeDaLinha(destaque: boolean) {
  return cn("text-small", destaque ? "font-medium text-foreground" : "font-normal text-muted-foreground");
}

/** O número de uma linha: sempre forte; o destaque em tinta cheia. */
function valorDaLinha(destaque: boolean) {
  return cn("whitespace-nowrap text-small font-semibold tabular-nums", destaque ? "text-foreground" : "text-muted-foreground");
}

function Partes({ g }: { g: Extract<GraficoDoAchado, { tipo: "partes" }> }) {
  const partes = g.partes.filter((p) => num(p.valor) !== null && p.valor > 0);
  const [primeira, ...resto] = partes;
  if (!primeira) return null;
  return (
    <div className="flex flex-col gap-2.5">
      <Rotulo>{g.rotulo}</Rotulo>
      <div className="flex items-baseline gap-2">
        <span className="text-h3 font-semibold leading-none tracking-tight tabular-nums text-foreground">
          {formatar(primeira.valor, "percentual")}
        </span>
        <span className="text-small font-medium text-foreground">{primeira.rotulo}</span>
      </div>
      <div className="flex h-3.5 gap-0.5">
        {partes.map((p, i) => (
          <div
            key={p.rotulo}
            title={`${p.rotulo}: ${formatar(p.valor, "percentual")}`}
            className={cn(i === 0 && "rounded-l-full", i === partes.length - 1 && "rounded-r-full")}
            style={{ flex: `${p.valor} 1 0`, background: cor(p.cor) }}
          />
        ))}
      </div>
      {resto.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {resto.map((p) => (
            <span key={p.rotulo} className="flex items-center gap-1.5 text-caption text-muted-foreground">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: cor(p.cor) }} />
              <span className="font-normal">{p.rotulo}</span>
              <span className="font-semibold tabular-nums">{formatar(p.valor, "percentual")}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Halteres({ g }: { g: Extract<GraficoDoAchado, { tipo: "halteres" }> }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Rotulo>{g.rotulo}</Rotulo>
        <span className="flex items-center gap-3 text-caption font-normal text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-full border-2 border-muted-foreground/50" />
            {g.de}
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-full bg-foreground" />
            {g.para}
          </span>
        </span>
      </div>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-x-3 gap-y-3.5">
        {g.linhas.map((l, i) => {
          const de = pos(l.de, g.minimo, g.maximo);
          const para = pos(l.para, g.minimo, g.maximo);
          return (
            <div key={l.rotulo} className="contents">
              <span className={nomeDaLinha(i === 0)}>{l.rotulo}</span>
              <div
                className="relative h-5"
                title={`${l.rotulo}: ${formatar(l.de, "percentual")} para ${formatar(l.para, "percentual")}`}
              >
                <span
                  className="absolute top-2 h-1 rounded-full"
                  style={{ left: `${Math.min(de, para)}%`, width: `${Math.abs(para - de)}%`, background: cor(l.cor), opacity: 0.35 }}
                />
                <span
                  className="absolute top-1 size-3 -translate-x-1/2 rounded-full border-2 border-muted-foreground/50 bg-background"
                  style={{ left: `${de}%` }}
                />
                <span
                  className="absolute top-0.5 size-4 -translate-x-1/2 rounded-full ring-2 ring-background"
                  style={{ left: `${para}%`, background: cor(l.cor) }}
                />
              </div>
              <span className={cn("text-right", valorDaLinha(i === 0), i === 0 && "text-body")}>
                {l.diferenca ?? formatar(l.para - l.de, "variacao")}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Variacao({ g }: { g: Extract<GraficoDoAchado, { tipo: "variacao" }> }) {
  const zero = pos(0, g.minimo, g.maximo);
  return (
    <div className="flex flex-col gap-3">
      <Rotulo>{g.rotulo}</Rotulo>
      {/* O valor mora numa coluna própria, como nos outros gráficos: rótulo
          flutuando na ponta da barra passava da borda do cartão ("+6,0%
          premissa") e encostava na barra negativa. */}
      <div className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_4.5rem] items-center gap-x-3 gap-y-4">
        {g.linhas.map((l) => {
          const p = pos(l.valor, g.minimo, g.maximo);
          const positivo = l.valor >= 0;
          const destaque = !l.premissa && l.cor !== "neutro";
          return (
            <div key={l.rotulo} className="contents">
              <span className={nomeDaLinha(destaque)}>{l.rotulo}</span>
              <div className="relative h-7" title={`${l.rotulo}: ${formatar(l.valor, "variacao")}`}>
                <span className="absolute -bottom-1.5 -top-1.5 w-px bg-muted-foreground/40" style={{ left: `${zero}%` }} />
                <span
                  className={cn(
                    "absolute top-1.5 box-border h-4",
                    positivo ? "rounded-r-full" : "rounded-l-full",
                    l.premissa && "border-[1.5px] border-dashed border-muted-foreground/60",
                    l.premissa && (positivo ? "border-l-0" : "border-r-0"),
                  )}
                  style={{
                    left: `${Math.min(zero, p)}%`,
                    width: `${Math.abs(p - zero)}%`,
                    background: l.premissa ? "transparent" : cor(l.cor),
                  }}
                />
              </div>
              <span className="flex flex-col items-end leading-tight">
                <span className={cn("whitespace-nowrap tabular-nums", destaque ? "text-body font-semibold text-foreground" : "text-small font-semibold text-muted-foreground")}>
                  {formatar(l.valor, "variacao")}
                </span>
                {l.premissa && <span className="text-tiny font-normal text-muted-foreground">premissa</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Faixa({ g }: { g: Extract<GraficoDoAchado, { tipo: "faixa" }> }) {
  const [a, b] = g.faixa;
  const inicio = pos(a, g.minimo, g.maximo);
  const fim = pos(b, g.minimo, g.maximo);
  return (
    <div className="flex flex-col gap-3">
      <Rotulo>{g.rotulo}</Rotulo>
      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] items-center gap-x-3 gap-y-3">
        {g.linhas.map((l, i) => (
          <div key={l.rotulo} className="contents">
            <span className={nomeDaLinha(i === 0)}>{l.rotulo}</span>
            <div className="relative h-4 rounded-full" style={{ background: TRILHO }} title={`${l.rotulo}: ${formatar(l.valor, "percentual")}`}>
              <span className="absolute inset-y-0 rounded-full bg-muted" style={{ left: `${inicio}%`, width: `${fim - inicio}%` }} />
              <span
                className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full"
                style={{ left: `${pos(l.valor, g.minimo, g.maximo)}%`, background: cor(l.cor) }}
              />
            </div>
            <span className={cn("text-right", valorDaLinha(true), "text-body")}>{formatar(l.valor, "percentual")}</span>
          </div>
        ))}
        <span />
        <span className="relative h-3 text-tiny font-normal text-muted-foreground">
          <span className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${inicio}%` }}>{formatar(a, "percentual")}</span>
          <span className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${fim}%` }}>{formatar(b, "percentual")}</span>
        </span>
        <span />
      </div>
    </div>
  );
}

function Barras({ g }: { g: Extract<GraficoDoAchado, { tipo: "barras" }> }) {
  const unidade = g.unidade ?? "%";
  const ref = g.referencia && num(g.referencia.valor) !== null ? g.referencia : null;
  return (
    <div className="flex flex-col gap-3">
      <Rotulo>{g.rotulo}</Rotulo>
      <div className="grid grid-cols-[7rem_minmax(0,1fr)_4.5rem] items-center gap-x-3 gap-y-3.5">
        {ref && (
          <>
            <span />
            <span className="relative h-4">
              <span
                className="absolute bottom-0 whitespace-nowrap pr-2 text-caption font-semibold text-foreground"
                style={{ right: `${100 - pos(ref.valor, 0, g.maximo)}%` }}
              >
                {ref.rotulo}
              </span>
            </span>
            <span />
          </>
        )}
        {g.linhas.map((l, i) => {
          const destaque = l.cor !== "neutro";
          return (
            <div key={`${l.rotulo}-${i}`} className="contents">
              <span className="flex min-w-0 flex-col">
                <span className={cn("truncate", nomeDaLinha(destaque))}>{l.rotulo}</span>
                {has(l.posicao) && <span className="text-tiny font-normal text-muted-foreground">{l.posicao}</span>}
              </span>
              <span
                className="relative flex h-6 items-center rounded-r-full"
                title={`${l.rotulo}: ${l.texto ?? `${l.valor}${unidade}`}`}
              >
                <span className="absolute inset-y-1 left-0 right-0 rounded-r-full" style={{ background: TRILHO }} />
                <span className="relative h-4 rounded-r-full" style={{ width: `${pos(l.valor, 0, g.maximo)}%`, background: cor(l.cor) }} />
                {ref && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-2 -top-2 border-l-2 border-dashed border-foreground/60"
                    style={{ left: `${pos(ref.valor, 0, g.maximo)}%` }}
                  />
                )}
              </span>
              <span className={cn(valorDaLinha(destaque), destaque && "text-body")}>
                {l.texto ?? `${l.valor.toLocaleString("pt-BR")}${unidade}`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Pares({ g }: { g: Extract<GraficoDoAchado, { tipo: "pares" }> }) {
  const maximos = [0, 1].map((c) => Math.max(...g.linhas.map((l) => num(l.valores[c]) ?? 0), 1));
  return (
    <div className="flex flex-col gap-3">
      <Rotulo>{g.rotulo}</Rotulo>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-5 gap-y-3.5">
        <span />
        <span className="text-caption font-normal text-muted-foreground">{g.colunas[0]}</span>
        <span className="text-caption font-normal text-muted-foreground">{g.colunas[1]}</span>
        {g.linhas.map((l, i) => (
          <div key={l.rotulo} className="contents">
            <span className={nomeDaLinha(i === 0)}>{l.rotulo}</span>
            {[0, 1].map((c) => (
              <span key={c} className="flex min-w-0 items-center gap-2" title={`${l.rotulo}: ${l.textos[c]}`}>
                <span className="flex h-4 min-w-0 flex-1 items-center rounded-r-full" style={{ background: TRILHO }}>
                  <span
                    className="h-4 rounded-r-full"
                    style={{ width: `${Math.max(3, ((num(l.valores[c]) ?? 0) / maximos[c]) * 100)}%`, background: cor(l.cor) }}
                  />
                </span>
                <span className={cn("shrink-0", valorDaLinha(i === 0), i === 0 && "text-body")}>{l.textos[c]}</span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Grafico({ g }: { g: GraficoDoAchado }) {
  switch (g.tipo) {
    case "partes":
      return <Partes g={g} />;
    case "halteres":
      return <Halteres g={g} />;
    case "variacao":
      return <Variacao g={g} />;
    case "faixa":
      return <Faixa g={g} />;
    case "barras":
      return <Barras g={g} />;
    case "pares":
      return <Pares g={g} />;
    default:
      return null;
  }
}

export function AchadosEmGraficos({ achados }: { achados: AchadoEmGrafico[] }) {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {achados.map((a) => (
        <article key={a.titulo} className="flex min-w-0 flex-col gap-6 rounded-xl border border-border/60 bg-card p-6">
          <header className="flex flex-col gap-1.5">
            <span className={cn("text-caption font-medium", a.divergencia ? "text-muted-foreground" : "text-primary")}>
              {a.divergencia ? "Divergência" : a.tema}
            </span>
            <h3 className="text-h5 font-semibold leading-snug text-foreground">{a.titulo}</h3>
            {has(a.subtitulo) && <p className="text-small font-normal text-muted-foreground">{a.subtitulo}</p>}
          </header>
          {a.graficos.map((g, i) => (
            <div key={i}>
              <Grafico g={g} />
            </div>
          ))}
          {has(a.nota) && <p className="text-small font-normal text-muted-foreground">{a.nota}</p>}
          {has(a.fonte) && <p className="mt-auto text-tiny font-normal text-muted-foreground">{a.fonte}</p>}
        </article>
      ))}
    </div>
  );
}

const TIPOS = new Set(["partes", "halteres", "variacao", "faixa", "barras", "pares"]);

/** Gráfico com o mínimo para desenhar: tipo conhecido e ao menos uma linha. */
function graficoValido(g: GraficoDoAchado): boolean {
  if (!g || !TIPOS.has(g.tipo)) return false;
  if (g.tipo === "partes") return list(g.partes).some((p) => num(p.valor) !== null);
  if (g.tipo === "pares") return list(g.linhas).length > 0 && Array.isArray(g.colunas) && g.colunas.length === 2;
  return list((g as { linhas?: unknown[] }).linhas).length > 0;
}

export const achadosEmGraficos = modulo<Dados, { achados: AchadoEmGrafico[] }>({
  rotulo: "Achados em gráfico",
  secao: "achados_em_graficos",
  aba: "posicao",
  componente: AchadosEmGraficos,
  adapter: ({ limpo }) => {
    const achados = list(limpo.achados_em_graficos)
      .filter((a) => has(a.titulo))
      .map((a) => ({ ...a, tema: text(a.tema), graficos: list(a.graficos).filter(graficoValido) }))
      .filter((a) => a.graficos.length > 0);
    return achados.length > 0 ? { achados } : null;
  },
});
