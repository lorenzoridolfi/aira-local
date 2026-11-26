/**
 * Módulos da forma IDEAÇÃO (`readout-ideation-workshop`), o brainstorm.
 *
 * O que era `IdeationReadout.tsx` (444 linhas de composição) vira dez módulos
 * sobre os blocos de `readout-blocks`/`readout-viz`, cada um dono de um pedaço
 * do `.context.json`. A hierarquia decisão-primeiro continua no layout
 * (`layouts.ts`): Recomendação (hero + síntese), Ideias (cards por lente),
 * Priorização (ranking + scatter + matriz), Plano de ação e Bastidores.
 * Seções sem fonte somem. Pesquisa: docs/research/deliverables/innovation-crew.md.
 */

import {
  AlertTriangle,
  Check,
  Eye,
  FileText,
  FlaskConical,
  Gauge,
  ListChecks,
  Package,
  Quote,
  Scale,
  Target,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ReadoutData } from "../lib/squad-engine";
import { cleanList, has, list, num, text } from "../lib/readout";
import {
  Avatar,
  BulletList,
  Field,
  InsightGrid,
  Prose,
  RecommendationCard,
  Section,
  TermPair,
} from "../components/readout-blocks";
import {
  CriteriaChips,
  PriorityMatrix,
  RankingBars,
  ScatterMatrix,
  scatterPoints,
} from "../components/readout-viz";
import { ExpandableCard } from "../components/ExpandableCard";
import { modulo } from "./types";

type Sintese = ReadoutData["sintese"];
type Decisao = ReadoutData["decisao"];
type Plano = ReadoutData["plano"];

/* ── Recomendação: o conceito vencedor + a síntese ───────────────────────── */

function RecomendacaoDaIdeacao({ s, hero }: { s: Sintese; hero: boolean }) {
  return (
    <>
      {hero && (
        /* Herói FLAT — o fundo da aba é a superfície; grupos por espaçamento. */
        <RecommendationCard
          flat
          title={text(s.nome_da_recomendacao)}
          description={text(s.descricao_recomendacao)}
          rationale={text(s.racional)}
          firstAction={text(s.primeira_acao)}
        />
      )}
      {/* Insights de 2º nível: grade flat de 2 colunas, sem virar 4 cards. */}
      <InsightGrid>
        {has(s.concordancias) && (
          <Section flat icon={Check} iconClass="text-emerald-600" title="Onde a equipe converge">
            <Prose>{text(s.concordancias)}</Prose>
          </Section>
        )}
        {has(s.divergencias) && (
          <Section flat icon={Scale} iconClass="text-amber-600" title="Onde ainda diverge">
            <Prose>{text(s.divergencias)}</Prose>
          </Section>
        )}
        {has(s.pontos_cegos) && (
          <Section flat icon={Eye} title="Pontos cegos que apareceram">
            <Prose>{text(s.pontos_cegos)}</Prose>
          </Section>
        )}
        {has(s.criterios_sucesso) && (
          <Section flat icon={Target} iconClass="text-primary" title="Como saber se deu certo">
            <Prose>{text(s.criterios_sucesso)}</Prose>
          </Section>
        )}
      </InsightGrid>
    </>
  );
}

export const recomendacaoDaIdeacao = modulo<ReadoutData, { s: Sintese; hero: boolean }>({
  rotulo: "Recomendação da ideação",
  secao: "sintese",
  aba: "recomendacao",
  componente: RecomendacaoDaIdeacao,
  adapter: ({ raw }) => {
    const s = raw.sintese ?? ({} as Sintese);
    const hero =
      has(s.nome_da_recomendacao) ||
      has(s.descricao_recomendacao) ||
      has(s.racional) ||
      has(s.primeira_acao);
    const insights =
      has(s.concordancias) || has(s.divergencias) || has(s.pontos_cegos) || has(s.criterios_sucesso);
    return hero || insights ? { s, hero } : null;
  },
});

/* ── Ideias: um card por lente, em mural de duas colunas ─────────────────── */

/** Card de ideias por lente — preview de 2 linhas por ideia (truncado) que
    expande pro texto completo via ExpandableCard. Numeração `1./2.` quando há +1
    ideia (sem marcador quando só 1 — nada de ícone); divisória entre ideias; o
    texto (sm regular) alinha à esquerda com o título (coluna do marcador =
    largura do avatar + mesmo gap). */
function IdeaCard({ name, ideias }: { name: string; ideias: string[] }) {
  const multiple = ideias.length > 1;
  return (
    <ExpandableCard
      count={ideias.length}
      header={
        <div className="flex items-center gap-3">
          <Avatar name={name} />
          <h3 className="truncate text-sm font-semibold text-foreground">{name}</h3>
        </div>
      }
    >
      {(open) => (
        <ul className="divide-y divide-border/60">
          {ideias.map((idea, i) => (
            <li key={`${i}-${idea}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
              <span className="flex h-[1.625em] w-6 shrink-0 items-center justify-center text-sm font-medium tabular-nums text-muted-foreground">
                {multiple ? `${i + 1}.` : null}
              </span>
              <p
                className={cn(
                  "flex-1 text-sm font-normal leading-relaxed text-muted-foreground",
                  !open && "line-clamp-2",
                )}
              >
                {idea}
              </p>
            </li>
          ))}
        </ul>
      )}
    </ExpandableCard>
  );
}

interface Lente {
  nome: string;
  ideias: string[];
}

/** Masonry de 2 colunas com split fixo (1ª/2ª metade): cada coluna empilha os
    cards com gap uniforme e cada card dá "hug" no conteúdo. Split fixo evita
    rebalance ao expandir e mantém a ordem no mobile (coluna única). As duas
    colunas são filhas diretas do painel (`md:flex-row` no layout). */
function IdeiasPorLente({ colunas }: { colunas: Lente[][] }) {
  return (
    <>
      {colunas.map((col, ci) => (
        <div key={ci} className="flex flex-1 flex-col gap-5">
          {col.map((p) => (
            <IdeaCard key={p.nome} name={p.nome} ideias={p.ideias} />
          ))}
        </div>
      ))}
    </>
  );
}

export const ideiasPorLente = modulo<ReadoutData, { colunas: Lente[][] }>({
  rotulo: "Ideias por lente",
  secao: "bastidores.ideias_por_participante",
  aba: "ideias",
  componente: IdeiasPorLente,
  adapter: ({ raw }) => {
    const inventario = list(raw.bastidores?.ideias_por_participante)
      .map((p) => ({ nome: text(p.nome) ?? "Participante", ideias: cleanList(p.ideias) }))
      .filter((p) => p.ideias.length > 0);
    if (inventario.length === 0) return null;
    const mid = Math.ceil(inventario.length / 2);
    return { colunas: [inventario.slice(0, mid), inventario.slice(mid)] };
  },
});

/* ── Priorização: ranking, scatter, matriz ───────────────────────────────── */

function decisaoDe(raw: ReadoutData) {
  const decisao = raw.decisao ?? ({} as Decisao);
  const criterios = list(decisao.criterios).filter((c) => has(c.nome));
  const ranking = list(decisao.ranking).filter((r) => has(r.ideia));
  const matriz = list(decisao.matriz).filter((m) => has(m.ideia));
  // A grade numérica só vale com ≥2 ideias pontuadas de verdade. Com o modelo
  // local, em geral só a vencedora vem preenchida → mostramos os critérios como
  // chips (dado confiável) no lugar de uma grade quase toda "·".
  const matrixSubstantial =
    matriz.filter((m) => list(m.celulas).some((c) => num(c) !== null)).length >= 2;
  return { criterios, ranking, matriz, matrixSubstantial };
}

function RankingDeIdeias({ ranking }: { ranking: Decisao["ranking"] }) {
  const points = scatterPoints(ranking);
  return (
    <>
      <RankingBars
        ranking={ranking}
        title="Ranking das ideias"
        winnerLabel="Vencedora"
        // O scatter logo abaixo já mostra os dois eixos por ideia.
        showAxes={points.length < 2}
      />
      {points.length >= 2 && (
        <ScatterMatrix points={points} title="Matriz de impacto e viabilidade" />
      )}
    </>
  );
}

export const rankingDeIdeias = modulo<ReadoutData, { ranking: Decisao["ranking"] }>({
  rotulo: "Ranking das ideias",
  secao: "decisao.ranking",
  aba: "priorizacao",
  componente: RankingDeIdeias,
  adapter: ({ raw }) => {
    const { ranking } = decisaoDe(raw);
    return ranking.length > 0 ? { ranking } : null;
  },
});

interface MatrizProps {
  criterios: Decisao["criterios"];
  matriz: Decisao["matriz"];
  ranking: Decisao["ranking"];
  substancial: boolean;
}

/** A grade de decisão como seção PLANA — só com dado real (≥2 ideias
    pontuadas E critérios); senão o módulo de critérios assume, em chips. */
function MatrizDeDecisao({ criterios, matriz, ranking, substancial }: MatrizProps) {
  if (!substancial || criterios.length === 0) return null;
  // Mesmo número/cor da ideia que no ranking acima (liga as leituras). Casa por nome.
  const rankIndex = new Map(ranking.map((r, i) => [text(r.ideia), i] as const));
  return (
    <PriorityMatrix
      title="Matriz de decisão"
      rowLabel="Ideia"
      criterios={criterios}
      matriz={matriz}
      rankIndex={rankIndex}
    />
  );
}

export const matrizDeDecisao = modulo<ReadoutData, MatrizProps>({
  rotulo: "Matriz de decisão",
  secao: "decisao.matriz",
  aba: "priorizacao",
  componente: MatrizDeDecisao,
  // Vivo com qualquer linha (é o que abria a aba antes); a grade em si só
  // desenha quando substancial.
  adapter: ({ raw }) => {
    const { criterios, ranking, matriz, matrixSubstantial } = decisaoDe(raw);
    return matriz.length > 0
      ? { criterios, matriz, ranking, substancial: matrixSubstantial }
      : null;
  },
});

function CriteriosDeAvaliacao({
  criterios,
  gradeVisivel,
}: {
  criterios: Decisao["criterios"];
  gradeVisivel: boolean;
}) {
  if (gradeVisivel) return null;
  return <CriteriaChips title="Critérios de avaliação" criterios={criterios} />;
}

export const criteriosDeAvaliacao = modulo<
  ReadoutData,
  { criterios: Decisao["criterios"]; gradeVisivel: boolean }
>({
  rotulo: "Critérios de avaliação",
  secao: "decisao.criterios",
  aba: "priorizacao",
  componente: CriteriosDeAvaliacao,
  adapter: ({ raw }) => {
    const { criterios, matrixSubstantial } = decisaoDe(raw);
    if (criterios.length === 0) return null;
    return { criterios, gradeVisivel: matrixSubstantial };
  },
});

/* ── Plano de ação ───────────────────────────────────────────────────────── */

interface PlanoProps {
  plano: Plano;
  responsaveis: Plano["responsaveis"];
  recursos: string[];
  riscos: string[];
}

function PlanoDeTeste({ plano, responsaveis, recursos, riscos }: PlanoProps) {
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
      <div className="flex flex-col gap-4">
        {has(plano.hipotese_central) && (
          <RecommendationCard
            kicker="Hipótese a validar"
            icon={FlaskConical}
            title="Hipótese central"
            description={text(plano.hipotese_central)}
          />
        )}
        {(has(plano.formato_teste) || has(plano.com_quem) || has(plano.o_que_medir)) && (
          <div className="grid gap-5 rounded-xl border border-border/60 p-5 sm:grid-cols-3">
            {has(plano.formato_teste) && (
              <Field icon={FlaskConical} label="Formato do teste">
                {text(plano.formato_teste)}
              </Field>
            )}
            {has(plano.com_quem) && (
              <Field icon={Users} label="Com quem testar">
                {text(plano.com_quem)}
              </Field>
            )}
            {has(plano.o_que_medir) && (
              <Field icon={Gauge} label="O que medir">
                {text(plano.o_que_medir)}
              </Field>
            )}
          </div>
        )}
        {responsaveis.length > 0 && (
          <Section flat icon={ListChecks} title="Quem toca o quê">
            <ul className="flex flex-col gap-3">
              {responsaveis.map((r, i) => (
                <li key={`${r.quem}-${i}`} className="flex gap-2.5 text-sm">
                  {has(r.quem) && (
                    <span className="flex h-[1.625em] shrink-0 items-center">
                      <Avatar name={r.quem as string} size="sm" />
                    </span>
                  )}
                  <TermPair term={has(r.quem) ? text(r.quem) : ""}>{text(r.o_que)}</TermPair>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
      <div className="flex flex-col gap-4">
        {recursos.length > 0 && (
          <Section flat icon={Package} title="Recursos necessários">
            <BulletList items={recursos} />
          </Section>
        )}
        {riscos.length > 0 && (
          <Section flat icon={AlertTriangle} title="Riscos de adoção">
            <BulletList items={riscos} />
          </Section>
        )}
      </div>
    </div>
  );
}

export const planoDeTeste = modulo<ReadoutData, PlanoProps>({
  rotulo: "Plano de teste",
  secao: "plano",
  aba: "plano",
  componente: PlanoDeTeste,
  adapter: ({ raw }) => {
    const plano = raw.plano ?? ({} as Plano);
    const responsaveis = list(plano.responsaveis).filter((r) => has(r.quem) || has(r.o_que));
    const recursos = cleanList(plano.recursos);
    const riscos = cleanList(plano.riscos_adocao);
    const vivo =
      has(plano.hipotese_central) ||
      has(plano.formato_teste) ||
      has(plano.com_quem) ||
      has(plano.o_que_medir) ||
      responsaveis.length > 0 ||
      recursos.length > 0 ||
      riscos.length > 0;
    return vivo ? { plano, responsaveis, recursos, riscos } : null;
  },
});

/* ── Bastidores: o percurso, em três seções ──────────────────────────────── */

function EnquadramentoDaIdeacao({ texto }: { texto: string }) {
  return (
    <Section flat icon={FileText} title="Como o problema foi enquadrado">
      <Prose>{texto}</Prose>
    </Section>
  );
}

export const enquadramentoDaIdeacao = modulo<ReadoutData, { texto: string }>({
  rotulo: "Como o problema foi enquadrado",
  secao: "bastidores.resumo_problem_definition",
  aba: "bastidores",
  componente: EnquadramentoDaIdeacao,
  adapter: ({ raw }) => {
    const t = text(raw.bastidores?.resumo_problem_definition);
    return t ? { texto: t } : null;
  },
});

type CriticaPorAutor = NonNullable<ReadoutData["bastidores"]["critica_por_participante"]>;

function CriticaPorPares({
  resumida,
  porAutor,
}: {
  resumida?: string;
  porAutor: CriticaPorAutor;
}) {
  return (
    <>
      {resumida && (
        <Section flat icon={Eye} title="Crítica cega por pares">
          <Prose>{resumida}</Prose>
        </Section>
      )}
      {porAutor.length > 0 && (
        <Section flat icon={Quote} title="A crítica de cada lente">
          <ul className="flex flex-col gap-3">
            {porAutor.map((c, i) => (
              <li key={`${c.nome}-${i}`} className="flex gap-2.5">
                <Avatar name={c.nome} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="text-xs font-medium text-foreground/90">{text(c.nome)}</p>
                  <div className="text-sm text-muted-foreground">
                    <Prose>{text(c.critica)}</Prose>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

export const criticaPorPares = modulo<
  ReadoutData,
  { resumida?: string; porAutor: CriticaPorAutor }
>({
  rotulo: "Crítica por pares",
  secao: "bastidores.critica_resumida + bastidores.critica_por_participante",
  aba: "bastidores",
  componente: CriticaPorPares,
  adapter: ({ raw }) => {
    const resumida = text(raw.bastidores?.critica_resumida);
    const porAutor = list(raw.bastidores?.critica_por_participante).filter(
      (c) => has(c.nome) && has(c.critica),
    );
    return resumida || porAutor.length > 0 ? { resumida, porAutor } : null;
  },
});

function DecisaoDaIdeacao({ texto }: { texto: string }) {
  return (
    <Section flat icon={Scale} title="Como o time decidiu">
      <Prose>{texto}</Prose>
    </Section>
  );
}

export const decisaoDaIdeacao = modulo<ReadoutData, { texto: string }>({
  rotulo: "Como o time decidiu",
  secao: "bastidores.resumo_decisao",
  aba: "bastidores",
  componente: DecisaoDaIdeacao,
  adapter: ({ raw }) => {
    const t = text(raw.bastidores?.resumo_decisao);
    return t ? { texto: t } : null;
  },
});
