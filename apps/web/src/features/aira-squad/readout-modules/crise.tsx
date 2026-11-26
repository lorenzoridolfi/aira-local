/**
 * Módulos da forma SIMULAÇÃO DE IMPACTOS (`readout-crisis-committee`): cenários
 * fictícios de futuro. Um só conjunto serve às variantes (consumidor, risco,
 * pensadores): a identidade vem do dado (nome do squad, lentes), nunca de
 * `if (squadId)`.
 *
 * O que era `CrisisCommitteeReadout.tsx` (769 linhas) vira sete módulos. A
 * anatomia decisão-primeiro segue no layout: Recomendação (postura, síntese,
 * custo de inação, ações), Mapa de impactos (grade horizonte × severidade,
 * impactos priorizados, leitura transversal, deliberação por especialista) e
 * Processo (reenquadramento, cenário, experts, bastidores).
 *
 * A grade é horizonte × severidade porque é o que a rubrica cobra
 * (library/knowledge/methods/readout-crisis.md). Impacto que não classifica
 * nos enums NÃO some — aparece abaixo da grade, rotulado. A síntese não vota
 * nem elege lente vencedora: divergência entre especialistas é informação.
 * Campo sem fonte some. Pesquisa: docs/research/deliverables/crisis-*.md.
 */

import { useMemo } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  FileText,
  Gauge,
  ListChecks,
  MessagesSquare,
  Target,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { cn } from "@/lib/utils";
import type {
  CrisisCommitteeData,
  CrisisMapaImpacto,
  CrisisMatrizLinha,
  ReadoutMeta,
} from "../lib/squad-engine";
import { cleanList, cleanRefs, has, list, text } from "../lib/readout";
import {
  Avatar,
  ColumnBands,
  LabeledBlock,
  LEVEL_VARIANT,
  levelKey,
  type LevelKey,
  Prose,
  ReadoutSectionGroup,
  Section,
  SectionHeader,
  TermPair,
  TextoComFontes,
} from "../components/readout-blocks";
import { CatDot, AgentsChips, VizHeading } from "../components/readout-viz";
import { ACCORDION_LIST_INSET, AccordionList, ExpandableCard } from "../components/ExpandableCard";
import { modulo } from "./types";

type Estrategia = NonNullable<CrisisCommitteeData["recomendacao_estrategica"]>;
type Cenario = CrisisCommitteeData["cenario"];
type Processo = CrisisCommitteeData["processo"];

/* ── 1 · A direção executiva ─────────────────────────────────────────────── */

/** Tom da postura. Ao contrário do nível de risco, aqui a cor NÃO é gravidade:
    as três posturas são igualmente legítimas — o que muda é a disposição que
    cada uma pede. Proativa avança (emerald), Defensiva-Preventiva se protege
    (amber), Monitoramento observa (neutro). O enum é fechado pelo motor
    (`_regras` do módulo, comparação exata): valor fora dele NÃO é postura e
    não vira badge. Até 10/09 caía no neutro, e o exemplo do contrato (a
    instrução "Escreva só o rótulo…") aparecia como badge na prévia do
    estúdio; um badge é um rótulo de um conjunto fechado, não texto. */
const POSTURA_VARIANT: Record<string, "success" | "warning" | "secondary"> = {
  proativa: "success",
  "defensiva-preventiva": "warning",
  monitoramento: "secondary",
};

/** O veredito da sessão: a postura em UMA palavra e a síntese que a justifica.
    FLAT — o fundo da aba é a superfície do veredito, como no comitê. */
function StrategyHero({ postura, sintese }: { postura?: string; sintese?: string }) {
  const variant = postura ? POSTURA_VARIANT[postura.trim().toLowerCase()] : undefined;
  return (
    <section className="flex flex-col gap-4">
      {postura && variant && (
        <div className="flex items-center gap-2">
          {/* O rótulo nomeia o que a badge carrega: sozinha, "Defensiva-
              Preventiva" não diz que é a POSTURA recomendada pelo comitê. */}
          <span className="text-[11px] font-semibold tracking-wide text-muted-foreground">
            Postura recomendada
          </span>
          <Badge variant={variant} size="2xs">
            {postura}
          </Badge>
        </div>
      )}
      {sintese && (
        /* TextoComFontes, não o texto cru: a síntese vem do motor AINDA com as
           tags [fonte:]/[premissa:] — era daqui que os colchetes vazavam. */
        <h2 className="text-xl font-semibold leading-snug text-foreground sm:text-2xl">
          <TextoComFontes>{sintese}</TextoComFontes>
        </h2>
      )}
    </section>
  );
}

/** O par que fecha a decisão: o que se perde sem agir, e quanta confiança a
    simulação declara ter na própria leitura.
    O custo de inação é o único bloco em âmbar do entregável — aqui o alerta é o
    conteúdo, não decoração: é a consequência de NÃO seguir a recomendação, e a
    rubrica cobra que ele venha quantificado. */
function InactionRow({ custo, confianca }: { custo?: string; confianca?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {custo && (
        <LabeledBlock
          icon={AlertTriangle}
          label="Custo de inação"
          labelClass="text-amber-700 dark:text-amber-500"
          className="rounded-lg border border-amber-600/30 bg-amber-500/5 p-4"
        >
          <p className="text-sm leading-relaxed text-foreground/90">
            <TextoComFontes>{custo}</TextoComFontes>
          </p>
        </LabeledBlock>
      )}
      {confianca && (
        <LabeledBlock
          icon={Gauge}
          label="Confiança da simulação"
          className="rounded-lg border border-border/60 bg-muted/30 p-4"
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            O comitê declara confiança <span className="font-semibold text-foreground">{confianca.toLowerCase()}</span>{" "}
            na leitura acima: é a régua para o quanto apoiar decisão nela sem
            checagem adicional.
          </p>
        </LabeledBlock>
      )}
    </div>
  );
}

/** As 3–5 ações prioritárias. Mesma tabela de 4 colunas do plano de ação do
    comitê — inclusive as bandas de coluna e o padding simétrico, porque é o
    mesmo objeto de leitura: uma linha por compromisso, com dono e prazo. */
function PriorityActions({ acoes }: { acoes: Estrategia["acoes_prioritarias"] }) {
  return (
    <LabeledBlock icon={ListChecks} label="Ações prioritárias" className="gap-2.5">
      <div className="overflow-x-auto rounded-lg">
        <table className="w-full border-collapse text-sm">
          <ColumnBands count={4} />
          <thead>
            <tr className="border-b border-border/60 text-left align-bottom text-xs">
              <th className="min-w-[160px] px-3 py-2.5 font-medium text-muted-foreground">Ação</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">Responsável</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">Prazo</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">Esforço</th>
            </tr>
          </thead>
          <tbody>
            {acoes.map((a, i) => (
              <tr key={`${a.acao}-${i}`} className="border-b border-border/40 align-top">
                <td className="px-3 py-3 font-medium text-foreground">
                  {has(a.acao) ? <TextoComFontes>{a.acao}</TextoComFontes> : "—"}
                </td>
                <td className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">
                  {text(a.responsavel) ?? "—"}
                </td>
                <td className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">
                  {text(a.prazo) ?? "—"}
                </td>
                <td className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">
                  {text(a.esforco) ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </LabeledBlock>
  );
}

interface EstrategiaProps {
  estrategia: Estrategia;
  acoes: Estrategia["acoes_prioritarias"];
}

/** Um assunto só: a postura, o que se perde sem ela e o que executá-la exige
    se leem juntos — daí o grupo. */
function RecomendacaoEstrategica({ estrategia, acoes }: EstrategiaProps) {
  return (
    <ReadoutSectionGroup>
      {(has(estrategia.postura) || has(estrategia.sintese_executiva)) && (
        <StrategyHero postura={text(estrategia.postura)} sintese={text(estrategia.sintese_executiva)} />
      )}
      {(has(estrategia.custo_de_inacao) || has(estrategia.confianca)) && (
        <InactionRow custo={text(estrategia.custo_de_inacao)} confianca={text(estrategia.confianca)} />
      )}
      {acoes.length > 0 && <PriorityActions acoes={acoes} />}
    </ReadoutSectionGroup>
  );
}

export const recomendacaoEstrategica = modulo<CrisisCommitteeData, EstrategiaProps>({
  rotulo: "Recomendação estratégica",
  secao: "recomendacao_estrategica",
  aba: "recomendacao",
  componente: RecomendacaoEstrategica,
  // Sessão anterior à V1.8 não traz nada disto e a aba some inteira.
  adapter: ({ raw }) => {
    const estrategia = raw.recomendacao_estrategica;
    const acoes = list(estrategia?.acoes_prioritarias).filter((a) => has(a.acao));
    const vivo =
      has(estrategia?.postura) ||
      has(estrategia?.sintese_executiva) ||
      has(estrategia?.custo_de_inacao) ||
      acoes.length > 0;
    return vivo && estrategia ? { estrategia, acoes } : null;
  },
});

/* ── 2 · O mapa de impactos ──────────────────────────────────────────────── */

/* Colunas da grade, na ordem do relógio: o que aperta primeiro à esquerda.
   Casamento por PREFIXO porque o motor escreve o enum com variações ("medio-
   longo prazo", "médio/longo", "6-12+ meses"); o prefixo é o que sobrevive a
   todas elas. */
const HORIZONTES: { key: string; label: string; prefixes: string[] }[] = [
  { key: "imediato", label: "Imediato", prefixes: ["imediat"] },
  { key: "curto", label: "Curto prazo", prefixes: ["curto"] },
  { key: "medio-longo", label: "Médio-longo prazo", prefixes: ["medio", "longo", "media"] },
];

/* Linhas: severidade alta no TOPO. A leitura da grade é de cima para baixo —
   o que dói mais aparece antes. */
const SEVERIDADES: { key: LevelKey; label: string }[] = [
  { key: "alto", label: "Alta" },
  { key: "medio", label: "Média" },
  { key: "baixo", label: "Baixa" },
];

function horizonteKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return HORIZONTES.find((h) => h.prefixes.some((p) => v.includes(p)))?.key ?? null;
}

/** Ponto de probabilidade. `title` porque cor sozinha não é encoding
    acessível — a legenda abaixo da grade e o rótulo na lista completam. */
function ProbabilityDot({ probabilidade }: { probabilidade?: string }) {
  const k = levelKey(probabilidade);
  return (
    <span
      title={k ? `Probabilidade ${probabilidade}` : "Probabilidade não declarada"}
      className={cn(
        "mt-[0.35em] size-1.5 shrink-0 rounded-full",
        k === "alto" && "bg-destructive",
        k === "medio" && "bg-amber-500",
        k === "baixo" && "bg-emerald-500",
        !k && "bg-muted-foreground/40",
      )}
    />
  );
}

function ProbabilityLegend() {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      <span>Ponto = probabilidade (a confiança da simulação no impacto):</span>
      {(["alto", "medio", "baixo"] as LevelKey[]).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <ProbabilityDot probabilidade={k} />
          {{ alto: "alta", medio: "média", baixo: "baixa" }[k]}
        </span>
      ))}
    </p>
  );
}

/** A grade HORIZONTE × SEVERIDADE: onde e quando o cenário atinge a
 * organização. É o enquadramento que faz a lista de impactos abaixo significar
 * alguma coisa — sem ela, oito impactos são oito parágrafos sem ordem.
 *
 * Cada célula traz só a ÁREA do impacto: a grade responde "onde aperta", e a
 * descrição inteira em nove células viraria um muro de texto ilegível a dois
 * metros. O detalhe vive na lista logo abaixo.
 *
 * A probabilidade (confiança da simulação naquele impacto) entra como ponto
 * colorido, não como fundo do chip: a POSIÇÃO já carrega duas dimensões, e
 * pintar o chip inteiro faria a terceira competir com a linha de severidade.
 *
 * Impacto que não classifica nos enums não some — sai numa lista rotulada
 * abaixo da grade, do mesmo jeito que os riscos órfãos do comitê. */
function ImpactGrid({ impactos }: { impactos: CrisisMapaImpacto[] }) {
  const { grade, foraDaGrade } = useMemo(() => {
    const grade = new Map<string, CrisisMapaImpacto[]>();
    const foraDaGrade: CrisisMapaImpacto[] = [];
    for (const i of impactos) {
      const h = horizonteKey(i.horizonte);
      const s = levelKey(i.severidade);
      if (!h || !s) {
        foraDaGrade.push(i);
        continue;
      }
      const cell = `${s}|${h}`;
      grade.set(cell, [...(grade.get(cell) ?? []), i]);
    }
    return { grade, foraDaGrade };
  }, [impactos]);

  return (
    <section className="flex flex-col gap-4">
      <VizHeading>Onde e quando o cenário atinge a organização</VizHeading>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            {/* `scope` explícito: numa tabela cruzada o leitor de tela precisa
                saber que a primeira coluna rotula a LINHA (severidade) e o topo
                rotula a COLUNA (horizonte). Sem isso, cada célula é lida solta e
                a grade — que é toda a informação aqui — não existe fora do
                visual. */}
            <tr className="text-left align-bottom text-xs">
              <th scope="col" className="w-24 px-2 pb-2 font-medium text-muted-foreground">
                Severidade
              </th>
              {HORIZONTES.map((h) => (
                <th key={h.key} scope="col" className="px-2 pb-2 font-medium text-muted-foreground">
                  {h.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SEVERIDADES.map((s) => (
              <tr key={s.key} className="align-top">
                <th
                  scope="row"
                  className="w-24 px-2 py-2 text-left align-middle text-xs font-medium text-muted-foreground"
                >
                  <Badge variant={LEVEL_VARIANT[s.key]} size="2xs">
                    {s.label}
                  </Badge>
                </th>
                {HORIZONTES.map((h) => {
                  const items = grade.get(`${s.key}|${h.key}`) ?? [];
                  return (
                    <td
                      key={h.key}
                      className="min-w-[140px] border border-border/40 bg-muted/20 p-2 align-top"
                    >
                      <div className="flex flex-col gap-1.5">
                        {items.map((i, n) => (
                          <span
                            key={`${i.area}-${n}`}
                            className="flex items-start gap-1.5 text-xs leading-snug text-foreground/90"
                          >
                            <ProbabilityDot probabilidade={i.probabilidade} />
                            <span>
                              <TextoComFontes>{text(i.area) ?? text(i.descricao)}</TextoComFontes>
                            </span>
                          </span>
                        ))}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ProbabilityLegend />
      {foraDaGrade.length > 0 && (
        <Section
          flat
          icon={AlertTriangle}
          iconClass="text-muted-foreground"
          title="Impactos sem classificação completa"
        >
          <ul className="flex flex-col gap-2">
            {foraDaGrade.map((i, n) => (
              <TermPair as="li" key={`${i.area}-${n}`} term={text(i.area)} separator="—">
                <TextoComFontes>{i.descricao}</TextoComFontes>
              </TermPair>
            ))}
          </ul>
        </Section>
      )}
    </section>
  );
}

/** Os impactos priorizados com o detalhe: descrição e — o que a grade não
    cabe — a ação ou dependência que cada um exige. Accordion porque fechado a
    lista inteira cabe na dobra e o leitor escolhe onde descer. */
function ImpactList({ impactos }: { impactos: CrisisMapaImpacto[] }) {
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>Impactos priorizados</VizHeading>
      <div className="grid gap-4 sm:grid-cols-2">
        {impactos.map((i, n) => {
          const sev = levelKey(i.severidade);
          return (
            <ExpandableCard
              key={`${i.area}-${n}`}
              marker="icon"
              header={
                <div className="flex items-start gap-2">
                  <h3 className="flex-1 text-sm font-semibold text-foreground">
                    {text(i.area) ?? "—"}
                  </h3>
                  {sev && (
                    <Badge variant={LEVEL_VARIANT[sev]} size="2xs" className="shrink-0">
                      Severidade {text(i.severidade)?.toLowerCase()}
                    </Badge>
                  )}
                </div>
              }
            >
              {(open) => (
                <div className="flex flex-col gap-2">
                  {has(i.descricao) && (
                    <p
                      className={cn(
                        "text-sm leading-relaxed text-muted-foreground",
                        !open && "line-clamp-2",
                      )}
                    >
                      <TextoComFontes>{i.descricao}</TextoComFontes>
                    </p>
                  )}
                  {open && has(i.horizonte) && (
                    <TermPair term="Horizonte">{text(i.horizonte)}</TermPair>
                  )}
                  {open && has(i.probabilidade) && (
                    <TermPair term="Probabilidade">{text(i.probabilidade)}</TermPair>
                  )}
                  {open && has(i.acao_dependencia) && (
                    <TermPair term="Ação ou dependência">
                      <TextoComFontes>{i.acao_dependencia}</TextoComFontes>
                    </TermPair>
                  )}
                </div>
              )}
            </ExpandableCard>
          );
        })}
      </div>
    </section>
  );
}

export const mapaDeImpactos = modulo<CrisisCommitteeData, { impactos: CrisisMapaImpacto[] }>({
  rotulo: "Mapa de impactos",
  secao: "mapa_impactos",
  aba: "mapa",
  /* Um assunto só: a grade e a lista são as duas leituras do MESMO conjunto
     de impactos — a grade enquadra (onde e quando), a lista entrega o
     detalhe. Mesma relação do scatter com o ranking no comitê. */
  componente: ({ impactos }) => (
    <ReadoutSectionGroup>
      <ImpactGrid impactos={impactos} />
      <ImpactList impactos={impactos} />
    </ReadoutSectionGroup>
  ),
  adapter: ({ raw }) => {
    const impactos = list(raw.mapa_impactos).filter((i) => has(i.area) || has(i.descricao));
    return impactos.length > 0 ? { impactos } : null;
  },
});

export const leituraTransversal = modulo<CrisisCommitteeData, { leitura: string[] }>({
  rotulo: "Leitura transversal",
  secao: "leitura_transversal",
  aba: "mapa",
  componente: ({ leitura }) => (
    <Section flat icon={Eye} title="O que atravessa as lentes">
      <div className="grid gap-3 sm:grid-cols-2">
        {leitura.map((item, i) => (
          <div
            key={`${i}-${item}`}
            className="flex gap-2.5 rounded-lg border border-border/60 bg-card p-4"
          >
            <CatDot index={i} className="mt-0.5" />
            <p className="text-sm leading-relaxed text-muted-foreground">
              <TextoComFontes>{item}</TextoComFontes>
            </p>
          </div>
        ))}
      </div>
    </Section>
  ),
  adapter: ({ raw }) => {
    const leitura = cleanList(raw.leitura_transversal);
    return leitura.length > 0 ? { leitura } : null;
  },
});

/* ── Matriz por especialista ─────────────────────────────────────────────── */

/** Gramática causal do futures wheel, sem a roda radial: três faixas com cor
    própria por estágio, na ordem esquerda → direita (empilham no mobile). Os
    conectores "gera" / "pede" ficam no cabeçalho da faixa — o schema não
    garante ligação 1:1 entre os itens. */
const STAGES = [
  { key: "impactos", label: "Impactos", accent: "text-amber-600", dot: "bg-amber-500" },
  { key: "efeitos", label: "Efeitos", accent: "text-blue-600", dot: "bg-blue-500" },
  { key: "recomendacoes", label: "Recomendações", accent: "text-emerald-600", dot: "bg-emerald-500" },
] as const;

function StageColumn({
  label,
  accent,
  dot,
  items,
  connector,
}: {
  label: string;
  accent: string;
  dot: string;
  items: string[];
  connector: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <p className={cn("flex items-center gap-1.5 text-[11px] font-semibold", accent)}>
        {connector && <ArrowRight className="size-3 shrink-0 text-muted-foreground/60" />}
        {label}
      </p>
      <ul className="flex flex-col gap-1.5">
        {items.map((item, i) => (
          <li key={`${i}-${item}`} className="flex gap-2 text-sm leading-relaxed text-muted-foreground">
            <span className={cn("mt-[0.55em] size-1 shrink-0 rounded-full", dot)} />
            <span>
              <TextoComFontes>{item}</TextoComFontes>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A deliberação de UM especialista: cabeçalho com autoria + lente, corpo com a
    cadeia causal em três faixas. Grupo PLANO — a separação entre especialistas
    vem do espaçamento da lista, não de moldura. Divergência entre especialistas
    é informação; não há lente vencedora. */
function SpecialistCard({ linha }: { linha: CrisisMatrizLinha }) {
  const nome = text(linha.especialista) ?? "·";
  const stages = STAGES.map((s) => ({ ...s, items: cleanList(linha[s.key]) })).filter(
    (s) => s.items.length > 0,
  );
  return (
    <article className="flex flex-col gap-4">
      <div className="flex items-center gap-2.5">
        <Avatar name={nome} />
        <div className="flex min-w-0 flex-col">
          <h3 className="text-sm font-semibold text-foreground">{nome}</h3>
          {has(linha.lente) && (
            <p className="text-xs text-muted-foreground">{text(linha.lente)}</p>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-4 md:flex-row md:gap-6">
        {stages.map((s, i) => (
          <StageColumn
            key={s.key}
            label={s.label}
            accent={s.accent}
            dot={s.dot}
            items={s.items}
            connector={i > 0}
          />
        ))}
      </div>
    </article>
  );
}

/** Linha da matriz com conteúdo real em pelo menos um estágio. */
function usableRows(data: CrisisCommitteeData): CrisisMatrizLinha[] {
  return list(data.matriz_impacto).filter(
    (l) =>
      has(l.especialista) &&
      (cleanList(l.impactos).length > 0 ||
        cleanList(l.efeitos).length > 0 ||
        cleanList(l.recomendacoes).length > 0),
  );
}

export const deliberacaoPorEspecialista = modulo<
  CrisisCommitteeData,
  { matriz: CrisisMatrizLinha[] }
>({
  rotulo: "Deliberação por especialista",
  secao: "matriz_impacto",
  aba: "mapa",
  componente: ({ matriz }) => (
    <section className="flex flex-col gap-4">
      <VizHeading>Deliberação por especialista</VizHeading>
      {/* Um assunto só, repetido por lente: a distância de ASSUNTO entre
          linhas da MESMA matriz desmancharia a leitura de tabela. */}
      <ReadoutSectionGroup>
        {matriz.map((linha, i) => (
          <SpecialistCard key={`${linha.especialista}-${i}`} linha={linha} />
        ))}
      </ReadoutSectionGroup>
    </section>
  ),
  adapter: ({ raw }) => {
    const matriz = usableRows(raw);
    return matriz.length > 0 ? { matriz } : null;
  },
});

/* ── 3 · Processo ─────────────────────────────────────────────────────────── */

/** Card accordion de texto longo: ícone + título, fechado clampa 2 linhas,
    aberto entrega o texto inteiro. Mesmo contrato do ProseCard do comitê. */
function ProseCard({ icon, title, body }: { icon: typeof Target; title: string; body: string }) {
  return (
    <ExpandableCard marker="icon" header={<SectionHeader icon={icon} title={title} />}>
      {(open) =>
        open ? (
          <Prose>{body}</Prose>
        ) : (
          /* Fechado o chip não cabe (a linha some no clamp), então a prévia usa
             a forma inline do cleanRefs — como o card de conceito do comitê. */
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {cleanRefs(body)}
          </p>
        )
      }
    </ExpandableCard>
  );
}

/** O enquadramento que a sessão produziu, FECHADO pelo roster de experts — o
    contexto responde o quê e QUEM antes de passar ao percurso, como no comitê.

    O reenquadramento não é accordion: é a virada intelectual da sessão (o
    recorte que o coordenador autorou a partir da preocupação declarada), e
    esconder atrás de um clique inverteria o propósito. O cenário original vai
    recolhido porque o usuário o escreveu — ele já sabe o que trouxe. */
function FramingBlock({ cenario, members }: { cenario: Cenario; members: ReadoutMeta["members"] }) {
  const temAccordion = has(cenario.preocupacao_central) || has(cenario.cenario_original);
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>Como o painel enquadrou a questão</VizHeading>
      {has(cenario.reenquadramento) && (
        <p className="border-l-2 border-primary/50 pl-4 text-base font-medium leading-snug text-foreground">
          <TextoComFontes>{cenario.reenquadramento}</TextoComFontes>
        </p>
      )}
      {temAccordion && (
        <AccordionList>
          {has(cenario.preocupacao_central) && (
            <ProseCard icon={Target} title="A preocupação declarada" body={text(cenario.preocupacao_central)!} />
          )}
          {has(cenario.cenario_original) && (
            <ProseCard icon={FileText} title="O cenário como você o trouxe" body={text(cenario.cenario_original)!} />
          )}
        </AccordionList>
      )}
      {/* Mesmo recuo das linhas da lista acima: os experts não são accordion,
          mas fecham a mesma seção. */}
      {members.length > 0 && (
        <div className={temAccordion ? ACCORDION_LIST_INSET : undefined}>
          <AgentsChips members={members} />
        </div>
      )}
    </section>
  );
}

export const enquadramentoDaCrise = modulo<
  CrisisCommitteeData,
  { cenario: Cenario; members: ReadoutMeta["members"] }
>({
  rotulo: "Enquadramento do cenário",
  secao: "cenario",
  aba: "contexto",
  componente: FramingBlock,
  adapter: ({ raw }) => {
    const cenario = raw.cenario ?? ({} as Cenario);
    const members = list(raw.meta?.members).filter((m) => has(m.name));
    const vivo =
      has(cenario.reenquadramento) ||
      has(cenario.preocupacao_central) ||
      has(cenario.cenario_original) ||
      members.length > 0;
    return vivo ? { cenario, members } : null;
  },
});

export const percursoDaCrise = modulo<CrisisCommitteeData, { processo: Processo }>({
  rotulo: "Percurso da simulação",
  secao: "processo",
  aba: "contexto",
  componente: ({ processo }) => (
    <AccordionList>
      {has(processo.resumo_enquadramento) && (
        <ProseCard icon={Target} title="Como o cenário foi estreitado" body={text(processo.resumo_enquadramento)!} />
      )}
      {has(processo.dinamica_do_painel) && (
        <ProseCard icon={MessagesSquare} title="Dinâmica do painel" body={text(processo.dinamica_do_painel)!} />
      )}
    </AccordionList>
  ),
  adapter: ({ raw }) => {
    const processo = raw.processo ?? ({} as Processo);
    return has(processo.resumo_enquadramento) || has(processo.dinamica_do_painel)
      ? { processo }
      : null;
  },
});
