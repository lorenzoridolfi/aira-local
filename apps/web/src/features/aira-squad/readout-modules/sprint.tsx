/**
 * Módulos da forma SPRINT DE CONCEITO (`readout-concept-ideation-sprint`), o
 * squad de inteligência estratégica Claro, desenhado para leitura de totem.
 *
 * O que era `ConceptIdeationReadout.tsx` (485 linhas) vira nove módulos. A
 * hierarquia decisão-primeiro segue no layout: Recomendação (o veredito com
 * o vencedor e os próximos passos + o ranking em barras), Conceitos
 * priorizados (scatter + matriz 360º + concept cards), Territórios (treemap +
 * clusters) e Bastidores (reenquadramento, divergência por lente, clustering).
 * Campo sem fonte some; nada de placeholder plausível.
 * Pesquisa de formato: docs/research/deliverables/claro-intelligence.md.
 */

import { Award, Compass, Layers, ListChecks, Map as MapIcon, Users } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { cn } from "@/lib/utils";
import type {
  ConceptIdeationConceito,
  ConceptIdeationData,
  ConceptIdeationDecisao,
  ConceptIdeationProcesso,
  ConceptIdeationRecomendacao,
  ConceptIdeationTerritorio,
} from "../lib/squad-engine";
import { cleanList, has, list, num, text } from "../lib/readout";
import { Avatar, LabeledBlock, Prose, Section, TermPair } from "../components/readout-blocks";
import {
  CatDot,
  CriteriaChips,
  PriorityMatrix,
  RankingBars,
  ScatterMatrix,
  scatterPoints,
  TerritoryTreemap,
} from "../components/readout-viz";
import { ExpandableCard } from "../components/ExpandableCard";
import { modulo } from "./types";

type Vencedor = { nome: string; score: number | null } | null;

function decisaoDe(raw: ConceptIdeationData) {
  const decisao = raw.decisao ?? ({} as ConceptIdeationDecisao);
  const criterios = list(decisao.criterios).filter((c) => has(c.nome));
  const ranking = list(decisao.ranking).filter((r) => has(r.ideia));
  const matriz = list(decisao.matriz).filter((m) => has(m.ideia));
  // Grade numérica só vale com ≥2 conceitos pontuados de verdade; senão os
  // critérios viram chips (dado confiável) no lugar de uma grade quase toda "·".
  const matrixSubstantial =
    matriz.filter((m) => list(m.celulas).some((c) => num(c) !== null)).length >= 2;
  return { criterios, ranking, matriz, matrixSubstantial };
}

/** Conceito vencedor do hero: flag `vencedora` no ranking (ou o topo como
    fallback); sem ranking, a linha vencedora da matriz. */
function vencedorDe(raw: ConceptIdeationData): Vencedor {
  const { ranking, matriz } = decisaoDe(raw);
  const top = ranking.find((r) => r.vencedora) ?? ranking[0];
  if (top) return { nome: top.ideia, score: num(top.score) };
  const linha = matriz.find((m) => m.vencedora);
  return linha ? { nome: linha.ideia, score: num(linha.total) } : null;
}

/* ── Recomendação: o veredito do sprint ──────────────────────────────────── */

interface HeroProps {
  principal?: string;
  racional?: string;
  vencedor: Vencedor;
  proximosPassos: string[];
}

/** O veredito do sprint como headline: conceito vencedor + condição de avanço
    (principal), racional em uma linha, o vencedor com score e os próximos
    passos como cauda executiva — a receita não tem plano de ação separado. */
function VereditoDoSprint({ principal, racional, vencedor, proximosPassos }: HeroProps) {
  /* FLAT: o fundo da aba Recomendação é a superfície do veredito — sem card e
     sem eyebrow (a aba ativa já diz "Recomendação"; repetir era ruído). Os
     grupos internos se separam por divisórias finas e espaçamento. */
  return (
    <section className="flex flex-col gap-5">
      {principal && (
        <h2 className="text-xl font-semibold leading-snug text-foreground sm:text-2xl">
          {principal}
        </h2>
      )}
      {racional && <p className="text-sm leading-relaxed text-muted-foreground">{racional}</p>}

      {vencedor && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
          <Award className="size-4 shrink-0 text-primary" />
          <span className="text-sm font-medium text-foreground">{vencedor.nome}</span>
          {vencedor.score !== null && (
            <Badge variant="success" size="2xs" className="shrink-0">
              Score {vencedor.score}
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">Conceito vencedor</span>
        </div>
      )}

      {proximosPassos.length > 0 && (
        <LabeledBlock
          icon={ListChecks}
          label="Próximos passos"
          className="gap-2.5 border-t border-border/60 pt-4"
        >
          <ol className="flex flex-col gap-2">
            {proximosPassos.map((step, i) => (
              <li key={step} className="flex gap-3 text-sm">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
                  {i + 1}
                </span>
                <span className="leading-relaxed text-muted-foreground">{step}</span>
              </li>
            ))}
          </ol>
        </LabeledBlock>
      )}
    </section>
  );
}

export const vereditoDoSprint = modulo<ConceptIdeationData, HeroProps>({
  rotulo: "Veredito do sprint",
  secao: "recomendacao",
  aba: "recomendacao",
  componente: VereditoDoSprint,
  adapter: ({ raw }) => {
    const recomendacao = raw.recomendacao ?? ({} as ConceptIdeationRecomendacao);
    const vencedor = vencedorDe(raw);
    const vivo = has(recomendacao.principal) || has(recomendacao.racional) || !!vencedor;
    if (!vivo) return null;
    return {
      principal: text(recomendacao.principal),
      racional: text(recomendacao.racional),
      vencedor,
      proximosPassos: cleanList(recomendacao.proximos_passos),
    };
  },
});

export const rankingDeConceitos = modulo<
  ConceptIdeationData,
  { ranking: ConceptIdeationDecisao["ranking"]; showAxes: boolean }
>({
  rotulo: "Ranking dos conceitos",
  secao: "decisao.ranking",
  aba: "recomendacao",
  componente: ({ ranking, showAxes }) => (
    <RankingBars ranking={ranking} title="Ranking dos conceitos" winnerLabel="Vencedor" showAxes={showAxes} />
  ),
  adapter: ({ raw }) => {
    const { ranking } = decisaoDe(raw);
    if (ranking.length === 0) return null;
    // O scatter na aba Conceitos já mostra os dois eixos por conceito.
    return { ranking, showAxes: scatterPoints(ranking).length < 2 };
  },
});

/* ── Conceitos priorizados: as leituras do campo + os cards ──────────────── */

/** A segunda leitura do ranking — impacto × viabilidade por quadrante. Não é
    dona de contrato nenhum: o dado é o de `ranking-de-conceitos`. */
export const dispersaoDeConceitos = modulo<
  ConceptIdeationData,
  { points: ReturnType<typeof scatterPoints> }
>({
  rotulo: "Mapa de impacto e viabilidade",
  secao: "-",
  aba: "conceitos",
  componente: ({ points }) => (
    <ScatterMatrix points={points} title="Matriz de impacto e viabilidade" />
  ),
  adapter: ({ raw }) => {
    const points = scatterPoints(decisaoDe(raw).ranking);
    return points.length >= 2 ? { points } : null;
  },
});

interface Matriz360Props {
  criterios: ConceptIdeationDecisao["criterios"];
  matriz: ConceptIdeationDecisao["matriz"];
  substancial: boolean;
}

function Matriz360({ criterios, matriz, substancial }: Matriz360Props) {
  if (!substancial || criterios.length === 0) return null;
  return (
    <PriorityMatrix
      title="Matriz de priorização 360º"
      rowLabel="Conceito"
      criterios={criterios}
      matriz={matriz}
    />
  );
}

export const matriz360 = modulo<ConceptIdeationData, Matriz360Props>({
  rotulo: "Matriz de priorização 360º",
  secao: "decisao.matriz",
  aba: "conceitos",
  componente: Matriz360,
  adapter: ({ raw }) => {
    const { criterios, matriz, matrixSubstantial } = decisaoDe(raw);
    return matriz.length > 0 ? { criterios, matriz, substancial: matrixSubstantial } : null;
  },
});

export const criterios360 = modulo<
  ConceptIdeationData,
  { criterios: ConceptIdeationDecisao["criterios"]; gradeVisivel: boolean }
>({
  rotulo: "Critérios da avaliação 360º",
  secao: "decisao.criterios",
  aba: "conceitos",
  componente: ({ criterios, gradeVisivel }) =>
    gradeVisivel ? null : <CriteriaChips title="Critérios da avaliação 360º" criterios={criterios} />,
  adapter: ({ raw }) => {
    const { criterios, matrixSubstantial } = decisaoDe(raw);
    return criterios.length > 0 ? { criterios, gradeVisivel: matrixSubstantial } : null;
  },
});

/** Concept card expansível: o território de origem entra como eyebrow ACIMA do
    título; fechado mostra título + score, a proposta de valor (o argumento de
    venda, sempre à vista) e o primeiro passo; aberto revela os mecanismos —
    tecnologia habilitadora e lógica financeira. */
function ConceptCard({
  c,
  score,
  winner,
}: {
  c: ConceptIdeationConceito;
  score: number | null;
  winner: boolean;
}) {
  return (
    <ExpandableCard
      className={cn(winner && "border-primary/40")}
      header={
        <div className="flex flex-col gap-1.5">
          {has(c.territorio) && (
            <span className="flex items-center gap-1 self-start rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground">
              <MapIcon className="size-3 shrink-0" />
              {text(c.territorio)}
            </span>
          )}
          <div className="flex items-start gap-2">
            <h3 className="min-w-0 flex-1 text-base font-semibold text-foreground">
              {text(c.nome)}
            </h3>
            {score !== null && (
              <Badge variant={winner ? "success" : "secondary"} size="2xs" className="shrink-0">
                Score {score}
              </Badge>
            )}
          </div>
        </div>
      }
    >
      {(open) => (
        <div className="flex flex-col gap-2.5">
          {has(c.proposta_de_valor) && (
            <p className={cn("text-sm leading-relaxed text-muted-foreground", !open && "line-clamp-2")}>
              {text(c.proposta_de_valor)}
            </p>
          )}
          {has(c.tecnologia_habilitadora) && (
            <TermPair term="Tecnologia habilitadora" className={cn(!open && "hidden")}>
              {text(c.tecnologia_habilitadora)}
            </TermPair>
          )}
          {has(c.logica_financeira) && (
            <TermPair term="Lógica financeira" className={cn(!open && "hidden")}>
              {text(c.logica_financeira)}
            </TermPair>
          )}
          {has(c.primeiro_passo) && (
            <div className="flex items-baseline gap-2.5 border-t border-border/50 pt-2.5">
              <span className="shrink-0 text-[10px] font-semibold tracking-wide text-primary">
                Primeiro passo
              </span>
              <span className="text-sm text-foreground/90">{text(c.primeiro_passo)}</span>
            </div>
          )}
        </div>
      )}
    </ExpandableCard>
  );
}

interface CardsProps {
  conceitos: ConceptIdeationConceito[];
  scoreByName: Map<string, number>;
  vencedor: Vencedor;
}

function CartoesDeConceito({ conceitos, scoreByName, vencedor }: CardsProps) {
  return (
    /* Grid 2×2 (1 coluna no mobile): com 3-4 conceitos, duas colunas dão
       fôlego horizontal ao texto — três espremiam o título. items-start deixa
       cada card dar "hug" no conteúdo ao expandir. */
    <div className="grid items-start gap-4 md:grid-cols-2">
      {conceitos.map((c, i) => (
        <ConceptCard
          key={`${c.nome}-${i}`}
          c={c}
          score={scoreByName.get(c.nome.trim()) ?? null}
          winner={!!vencedor && vencedor.nome.trim() === c.nome.trim()}
        />
      ))}
    </div>
  );
}

export const cartoesDeConceito = modulo<ConceptIdeationData, CardsProps>({
  rotulo: "Cards de conceito",
  secao: "conceitos",
  aba: "conceitos",
  componente: CartoesDeConceito,
  adapter: ({ raw }) => {
    const conceitos = list(raw.conceitos).filter((c) => has(c.nome));
    if (conceitos.length === 0) return null;
    /* Score por conceito: o ranking é a fonte primária; o total da matriz é o
       fallback. Chave = nome do conceito. */
    const { ranking, matriz } = decisaoDe(raw);
    const scoreByName = new Map<string, number>();
    matriz.forEach((m) => {
      const total = num(m.total);
      if (total !== null) scoreByName.set(m.ideia.trim(), total);
    });
    ranking.forEach((r) => {
      const score = num(r.score);
      if (score !== null) scoreByName.set(r.ideia.trim(), score);
    });
    return { conceitos, scoreByName, vencedor: vencedorDe(raw) };
  },
});

/* ── Territórios de solução ──────────────────────────────────────────────── */

/** Território de solução: fechado mostra o cluster e o que agrupa (com a
    contagem de ideias na badge); aberto lista as ideias do cluster. */
function TerritoryCard({ t, index }: { t: ConceptIdeationTerritorio; index: number }) {
  const ideias = cleanList(t.ideias);
  return (
    <ExpandableCard
      marker="dot"
      count={ideias.length > 0 ? ideias.length : undefined}
      header={
        <div className="flex items-center gap-2">
          <CatDot index={index} />
          <h3 className="text-sm font-semibold text-foreground">{text(t.nome)}</h3>
        </div>
      }
    >
      {(open) => (
        <div className="flex flex-col gap-2.5">
          {has(t.descricao) && (
            <p className={cn("text-sm leading-relaxed text-muted-foreground", !open && "line-clamp-2")}>
              {text(t.descricao)}
            </p>
          )}
          {ideias.length > 0 && (
            <ul className={cn("flex flex-col gap-1.5", !open && "hidden")}>
              {ideias.map((item, i) => (
                <li key={`${i}-${item}`} className="flex gap-2 text-sm text-muted-foreground">
                  <span className="flex h-[1.625em] shrink-0 items-center">
                    <span className="size-1 rounded-full bg-primary/50" />
                  </span>
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </ExpandableCard>
  );
}

function Territorios({ territorios }: { territorios: ConceptIdeationTerritorio[] }) {
  return (
    <>
      {/* O treemap dá a proporção entre clusters; os cards abaixo são o gêmeo
          em lista (nome, descrição e as ideias na íntegra). */}
      <TerritoryTreemap
        title="Mapa de territórios"
        caption="Área proporcional ao número de ideias do cluster"
        items={territorios.map((t, i) => ({
          nome: text(t.nome) ?? "",
          count: cleanList(t.ideias).length,
          index: i,
        }))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {territorios.map((t, i) => (
          <TerritoryCard key={`${t.nome}-${i}`} t={t} index={i} />
        ))}
      </div>
    </>
  );
}

export const territorios = modulo<ConceptIdeationData, { territorios: ConceptIdeationTerritorio[] }>({
  rotulo: "Territórios de solução",
  secao: "territorios",
  aba: "territorios",
  componente: Territorios,
  adapter: ({ raw }) => {
    const lista = list(raw.territorios).filter((t) => has(t.nome));
    return lista.length > 0 ? { territorios: lista } : null;
  },
});

/* ── Bastidores: o processo do sprint ────────────────────────────────────── */

type Lentes = ConceptIdeationProcesso["divergencia_por_lente"];

function PercursoDoSprint({
  reenquadramento,
  lentes,
  clustering,
}: {
  reenquadramento?: string;
  lentes: Lentes;
  clustering?: string;
}) {
  return (
    <>
      {reenquadramento && (
        <Section flat icon={Compass} title="Do desafio bruto à pergunta de abertura">
          <Prose>{reenquadramento}</Prose>
        </Section>
      )}
      {lentes.length > 0 && (
        <Section flat icon={Users} title="Divergência por lente">
          <ul className="flex flex-col gap-3">
            {lentes.map((l, i) => (
              <li key={`${l.nome}-${i}`} className="flex items-start gap-2.5 text-sm">
                <Avatar name={l.nome} size="sm" />
                <p className="leading-relaxed">
                  <span className="font-medium text-foreground">{text(l.nome)}</span>
                  {has(l.contribuicao) && (
                    <span className="text-muted-foreground">: {text(l.contribuicao)}</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {clustering && (
        <Section flat icon={Layers} title="Critério de agrupamento">
          <Prose>{clustering}</Prose>
        </Section>
      )}
    </>
  );
}

export const percursoDoSprint = modulo<
  ConceptIdeationData,
  { reenquadramento?: string; lentes: Lentes; clustering?: string }
>({
  rotulo: "Percurso do sprint",
  secao: "processo",
  aba: "bastidores",
  componente: PercursoDoSprint,
  adapter: ({ raw }) => {
    const processo = raw.processo ?? ({} as ConceptIdeationProcesso);
    const reenquadramento = text(processo.resumo_reenquadramento);
    const lentes = list(processo.divergencia_por_lente).filter((l) => has(l.nome));
    const clustering = text(processo.criterio_de_clustering);
    return reenquadramento || lentes.length > 0 || clustering
      ? { reenquadramento, lentes, clustering }
      : null;
  },
});
