/**
 * Módulos da forma COMITÊ DE OPORTUNIDADES (`readout-opportunity-committee`),
 * desenhada para leitura de totem (em pé, à distância, decisão em segundos).
 *
 * O que era `OpportunityCommitteeReadout.tsx` (1.215 linhas) vira onze
 * módulos. A organização em 3 seções, decisão-primeiro (validada com dados
 * reais em 2026-08-06), segue no layout:
 *   1. Recomendação: o veredito com a primeira ação e o critério de sucesso,
 *      o plano de ação, os riscos aninhados por oportunidade e, ao pé, as
 *      ideias descartadas.
 *   2. Mapa de oportunidades: a matriz abre a aba (a conta que ordena o
 *      campo; sem grade substancial, os critérios em chips), os cards de
 *      conceito com as 6 lentes e o parceiro sugerido, os eliminados, e o
 *      scatter impacto × esforço fechando.
 *   3. Processo: o reenquadramento do desafio ("Como podemos" em destaque)
 *      fechado pelo roster de experts, o percurso da sessão (bastidores) e as
 *      premissas críticas declaradas.
 *
 * O parecer do verificador NÃO aparece no entregável: é telemetria de
 * qualidade do motor, não conteúdo para quem lê a decisão.
 * Higiene de proveniência é RENDER-LEVEL: as tags SOBREVIVEM até o bloco que
 * renderiza o texto, e é lá que saem — `Prose`, `BulletList` e
 * `TextoComFontes` desenham o chip de procedência ao lado da frase. Só as
 * superfícies de PROSA leem de `raw`; nome, célula, rótulo e chip vêm de
 * `limpo`, porque `nome` é chave de join e uma tag ali quebraria o casamento.
 * O join risco↔conceito↔recomendado usa conceptKey (tolerante a acento e ao
 * prefixo de cluster "G1," que sessões antigas carregam na recomendação).
 * Seções sem fonte somem; nada de placeholder plausível.
 * Pesquisa de formato: docs/research/deliverables/opportunity-committee.md.
 */

import { useMemo, type ComponentType } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Gauge,
  Handshake,
  ListChecks,
  ListOrdered,
  MessagesSquare,
  ShieldAlert,
  Target,
  Users,
  type LucideIcon,
  XCircle,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { cn } from "@/lib/utils";
import type {
  CommitteeBastidores,
  CommitteeLentes,
  CommitteeRisco,
  OpportunityCommitteeData,
  ReadoutMeta,
} from "../lib/squad-engine";
import {
  cleanList,
  cleanRefs,
  COMMITTEE_LENS_ORDER,
  conceptKey,
  fmtNum,
  has,
  list,
  num,
  orderCommitteeMatrix,
  text,
  toParagraphs,
} from "../lib/readout";
import {
  BulletList,
  ColumnBands,
  LabeledBlock,
  MetricChip,
  Prose,
  ReadoutSectionGroup,
  Section,
  SectionHeader,
  TermPair,
  TextoComFontes,
} from "../components/readout-blocks";
import {
  CatDot,
  catColor,
  CriteriaChips,
  AgentsChips,
  heatBg,
  PriorityMatrix,
  ScatterMatrix,
  scatterPointsEsforco,
  VizHeading,
} from "../components/readout-viz";
import { ACCORDION_LIST_INSET, AccordionList, ExpandableCard } from "../components/ExpandableCard";
import { modulo, type Entrada } from "./types";

type Dados = OpportunityCommitteeData;
type Recomendacao = Dados["recomendacao"];
type Conceito = Dados["conceitos"][number];

/* ── Leituras compartilhadas entre módulos ───────────────────────────────── */

function conceitosDe({ raw, limpo }: Entrada<Dados>): Conceito[] {
  /* Os três campos de PROSA do conceito voltam crus, com as tags: são eles que
     carregam a citação, e é do texto deles que o chip nasce. Todo o resto do
     card — nome, maturidade, notas — continua vindo limpo, porque `nome` é
     chave de join (riscos, ranking, matriz) e uma tag ali quebraria o
     casamento em silêncio. O casamento é por índice, então acontece ANTES do
     filtro: filtrar primeiro e indexar depois desalinharia os dois lados no
     primeiro conceito sem nome. */
  const crus = list(raw.conceitos);
  return list(limpo.conceitos)
    .map((c, i) => ({
      ...c,
      conceito: crus[i]?.conceito ?? c.conceito,
      justificativa: crus[i]?.justificativa ?? c.justificativa,
      sizing: crus[i]?.sizing ?? c.sizing,
    }))
    .filter((c) => has(c.nome));
}

function decisaoDe({ limpo }: Entrada<Dados>) {
  const decisao = limpo.decisao ?? ({} as Dados["decisao"]);
  const criterios = list(decisao.criterios).filter((c) => has(c.nome));
  const ranking = list(decisao.ranking).filter((r) => has(r.ideia));
  const matriz = list(decisao.matriz).filter((m) => has(m.ideia));
  const eliminados = list(decisao.eliminados).filter((e) => has(e.conceito));
  // Grade numérica só vale com ≥2 conceitos pontuados de verdade; senão os
  // critérios viram chips (dado confiável) no lugar de uma grade quase toda "·".
  const matrixSubstantial =
    matriz.filter((m) => list(m.celulas).some((c) => num(c) !== null)).length >= 2;
  return { criterios, ranking, matriz, eliminados, matrixSubstantial };
}

function recomendadosDe({ limpo }: Entrada<Dados>) {
  const rec = limpo.recomendacao ?? ({} as Recomendacao);
  return list(rec.recomendados).filter((r) => has(r.conceito));
}

/* ── 1 · Recomendação ────────────────────────────────────────────────────── */

/** A recomendação executiva como headline do documento, ENXUTA: frase principal
    em tipografia display e racional. Só o veredito — a cauda operacional vem
    logo abaixo, na mesma aba. */
function DecisionHero({ principal, racional }: { principal?: string; racional?: string }) {
  /* FLAT: o fundo da aba Recomendação é a superfície do veredito — sem card.
     Sem rótulo: a aba já se chama Recomendação e o veredito abre em corpo de
     manchete — o eyebrow só repetia em cima do que o texto já diz. */
  return (
    <section className="flex flex-col gap-5">
      {principal && (
        <h2 className="text-xl font-semibold leading-snug text-foreground sm:text-2xl">
          {principal}
        </h2>
      )}
      {racional && <p className="text-sm leading-relaxed text-muted-foreground">{racional}</p>}
    </section>
  );
}

/** Um par rótulo→texto compacto dos cards de primeira ação / critério. Só fixa a
    escala menor (`text-xs`); o destaque do termo é do TermPair. */
function ActionMetaRow({ label, children }: { label: string; children: string }) {
  return (
    <TermPair term={label} className="text-xs">
      {children}
    </TermPair>
  );
}

/** A primeira ação (UMA só, em destaque — estrutura canônica de synthesis.md)
    lado a lado com o critério de sucesso que ela coloca à prova. O critério é
    qualitativo por decisão do designer (2026-08-06): comparação e direção,
    nunca número, limiar, prazo ou investimento. */
function FirstActionRow({
  primeiraAcao,
  criterioSucesso,
}: {
  primeiraAcao?: Recomendacao["primeira_acao"];
  criterioSucesso?: Recomendacao["criterio_de_sucesso"];
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {primeiraAcao && (
        <LabeledBlock
          icon={ListChecks}
          label="Primeira ação"
          labelClass="text-primary"
          className="rounded-lg border border-primary/30 bg-primary/5 p-4"
          bodyClass="flex flex-col gap-2"
        >
          <p className="text-sm font-medium leading-relaxed text-foreground">
            {text(primeiraAcao.acao)}
          </p>
          {has(primeiraAcao.responsavel) && (
            <ActionMetaRow label="Responsável">{text(primeiraAcao.responsavel)!}</ActionMetaRow>
          )}
          {has(primeiraAcao.recursos) && (
            <ActionMetaRow label="Recursos">{text(primeiraAcao.recursos)!}</ActionMetaRow>
          )}
        </LabeledBlock>
      )}
      {criterioSucesso && (
        /* Neutro, ao contrário do card ao lado: a primária marca A AÇÃO
           recomendada, e o critério é o que a coloca à prova — dois destaques
           lado a lado não destacam nada. */
        <LabeledBlock
          icon={Target}
          label="Critério de sucesso"
          className="rounded-lg border border-border/60 bg-muted/30 p-4"
          bodyClass="flex flex-col gap-2"
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            {text(criterioSucesso.hipotese)}
          </p>
          {has(criterioSucesso.o_que_medir) && (
            <ActionMetaRow label="O que medir">{text(criterioSucesso.o_que_medir)!}</ActionMetaRow>
          )}
          {has(criterioSucesso.comparado_a) && (
            <ActionMetaRow label="Comparado a">{text(criterioSucesso.comparado_a)!}</ActionMetaRow>
          )}
          {has(criterioSucesso.direcao) && (
            <ActionMetaRow label="Direção">{text(criterioSucesso.direcao)!}</ActionMetaRow>
          )}
        </LabeledBlock>
      )}
    </div>
  );
}

interface VereditoProps {
  principal?: string;
  racional?: string;
  primeiraAcao?: Recomendacao["primeira_acao"];
  criterioSucesso?: Recomendacao["criterio_de_sucesso"];
  /** O título que o layout dá ao bloco (`rotulos.titulo`); sem ele, a frase
      principal abre sozinha, como no comitê. O diagnóstico o chama de
      Objetivo, o nome do rito do cliente. */
  titulo?: string;
}

/** Um assunto só: o veredito e a primeira ação que ele gera se leem juntos,
    no respiro curto do grupo. O plano é outro assunto e vive no módulo ao
    lado, com o respiro do painel. */
function VereditoDoComite({ principal, racional, primeiraAcao, criterioSucesso, titulo }: VereditoProps) {
  return (
    <ReadoutSectionGroup>
      {titulo && (principal || racional) && (
        <div className="flex items-center gap-2">
          <Target className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-body font-semibold text-foreground">{titulo}</h2>
        </div>
      )}
      {(principal || racional) && <DecisionHero principal={principal} racional={racional} />}
      {(primeiraAcao || criterioSucesso) && (
        <FirstActionRow primeiraAcao={primeiraAcao} criterioSucesso={criterioSucesso} />
      )}
    </ReadoutSectionGroup>
  );
}

export const vereditoDoComite = modulo<Dados, VereditoProps>({
  rotulo: "Veredito do comitê",
  secao: "recomendacao.principal + racional + primeira_acao + criterio_de_sucesso + recomendados",
  aba: "recomendacao",
  componente: VereditoDoComite,
  adapter: ({ limpo }, opcoes) => {
    const rec = limpo.recomendacao ?? ({} as Recomendacao);
    // Fase 6 pós-2026-08-06; sessão antiga não traz os campos e os blocos somem.
    const primeiraAcao = has(rec.primeira_acao?.acao) ? rec.primeira_acao : undefined;
    const criterioSucesso = has(rec.criterio_de_sucesso?.hipotese) ? rec.criterio_de_sucesso : undefined;
    const principal = text(rec.principal);
    const racional = text(rec.racional);
    return principal || racional || primeiraAcao || criterioSucesso
      ? { principal, racional, primeiraAcao, criterioSucesso, titulo: opcoes?.rotulos?.titulo }
      : null;
  },
});

/** "não aplicável" é o preenchimento do motor para plano sem terceiro — é
    ausência declarada, não conteúdo, então vira "—" como qualquer campo vazio. */
function parceiroTexto(value: unknown): string {
  const v = text(value);
  return v && v.toLowerCase() !== "não aplicável" ? v : "—";
}

/** Plano de ação: a tabela do briefing (Oportunidade | Ação | Responsável |
    Parceiro — prazo e nível de investimento saíram em 2026-08-05: a sessão não
    produz base para nenhum). Entra como SEÇÃO (VizHeading, a mesma forma dos
    riscos e das ideias descartadas): a coluna Parceiro é o que a tabela tem
    de próprio, e o título "Oportunidade de parceria" nomeia isso. */
interface ActionPlanProps {
  planoAcao: Recomendacao["plano_de_acao"];
  /** O layout que reaproveita a tabela com outro vocabulário (a vigia do ciclo
      da leitura do canal, 08/10) troca o título e as colunas; sem rótulo, é o
      plano de ação do comitê. */
  rotulos?: Record<string, string>;
}

function ActionPlan({ planoAcao, rotulos }: ActionPlanProps) {
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>{rotulos?.titulo ?? "Oportunidade de parceria"}</VizHeading>
      {/* Mesma régua das tabelas de risco: Oportunidade (a chave da linha)
          em `text-sm`; cabeçalho e células secundárias em `text-xs`.
          Padding simétrico (px-3 em toda célula): a banda de coluna é o que
          delimita a coluna agora. */}
      <div className="overflow-x-auto rounded-lg">
        <table className="w-full border-collapse text-sm">
          <ColumnBands count={4} />
          <thead>
            <tr className="border-b border-border/60 text-left align-bottom text-xs">
              <th className="min-w-[140px] px-3 py-2.5 font-medium text-muted-foreground">{rotulos?.item ?? "Oportunidade"}</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">{rotulos?.acao ?? "Ação"}</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">{rotulos?.responsavel ?? "Responsável"}</th>
              <th className="px-3 py-2.5 font-medium text-muted-foreground">{rotulos?.parceiro ?? "Parceiro"}</th>
            </tr>
          </thead>
          <tbody>
            {planoAcao.map((p, i) => (
              <tr key={`${p.oportunidade}-${i}`} className="border-b border-border/40 align-top">
                <td className="px-3 py-3 font-medium text-foreground">{text(p.oportunidade) ?? "—"}</td>
                <td className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">{text(p.acao) ?? "—"}</td>
                <td className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">{text(p.responsavel) ?? "—"}</td>
                <td className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">{parceiroTexto(p.parceiro)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export const planoDeAcao = modulo<Dados, ActionPlanProps>({
  rotulo: "Plano de ação",
  secao: "recomendacao.plano_de_acao",
  aba: "recomendacao",
  componente: ActionPlan,
  adapter: ({ limpo }) => {
    const rec = limpo.recomendacao ?? ({} as Recomendacao);
    const planoAcao = list(rec.plano_de_acao).filter((p) => has(p.oportunidade) || has(p.acao));
    return planoAcao.length > 0 ? { planoAcao } : null;
  },
});

/** As ideias descartadas, no PÉ da aba (decisão do Edu, 2026-08-12). É a única
    lista do entregável que não reaparece em nenhum outro bloco, e também a
    menos urgente: quem lê em pé decide pelo que avança, não pelo que caiu.
    Título FORA do card, como seção — a mesma forma dos riscos logo acima. E o
    card deixou de ser accordion: sem nada abaixo para proteger, esconder
    metade da lista atrás de um clique é custo sem contrapartida. */
function DiscardedIdeas({ descartados }: { descartados: Recomendacao["descartados"] }) {
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>Ideias descartadas</VizHeading>
      {/* O recuo do corpo é resolvido DENTRO da lista, por uma coluna-espaçador
          em cada item: o número ocupa uma coluna w-4 + gap-2 e o texto corre na
          coluna ao lado, alinhado por toda a lista. */}
      <div className="rounded-xl border border-border/60 p-5">
        <ul className="flex flex-col gap-0.5">
          {descartados.map((r, i) => (
            <li
              key={`${text(r.conceito)}-${i}`}
              /* Sem hover: a linha não é clicável, e realce em algo inerte
                 promete uma ação que não existe. A CAIXA fica porque ela é a
                 área do alvo futuro. */
              className="-mx-2 flex gap-2 rounded-md px-2 py-1"
            >
              <span className="w-4 shrink-0 text-sm leading-relaxed tabular-nums text-muted-foreground">
                {i + 1}.
              </span>
              <TermPair as="div" term={text(r.conceito)} className="min-w-0 flex-1">
                {has(r.motivo) ? text(r.motivo) : null}
              </TermPair>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export const ideiasDescartadas = modulo<Dados, { descartados: Recomendacao["descartados"] }>({
  rotulo: "Ideias descartadas",
  secao: "recomendacao.descartados",
  aba: "recomendacao",
  componente: DiscardedIdeas,
  adapter: ({ limpo }) => {
    const rec = limpo.recomendacao ?? ({} as Recomendacao);
    const descartados = list(rec.descartados).filter((r) => has(r.conceito));
    return descartados.length > 0 ? { descartados } : null;
  },
});

/* ── Riscos aninhados por oportunidade ── */

type RiskVariant = "error" | "warning" | "success" | "secondary";
type RiskLevel = { label: string; variant: RiskVariant; icon?: LucideIcon };

/** Nível do risco: badge + tinta + glifo. A tinta sai do MESMO token do badge
    (destructive / warning / success) — cor redundante com o rótulo. O glifo é
    o TERCEIRO canal, e o único que sobrevive ao PDF impresso em preto e
    branco. Nível fora desta tabela fica SEM glifo. */
const RISK_LEVEL: Record<string, RiskLevel> = {
  alto: { label: "Alto", variant: "error", icon: AlertTriangle },
  medio: { label: "Médio", variant: "warning", icon: AlertCircle },
  baixo: { label: "Baixo", variant: "success", icon: CheckCircle2 },
};

/** Chave normalizada do nível: minúscula e sem acento — o motor escreve ora
 *  "medio", ora "Médio". O range dos combinantes vai em `\u0300-\u036f` e NÃO
 *  nos caracteres literais: soltos no fonte eles são invisíveis e qualquer
 *  normalização do arquivo os apaga sem deixar rastro. */
function riskKey(nivel: unknown): string {
  return typeof nivel === "string"
    ? nivel.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    : "";
}

function riskLevel(nivel: unknown): RiskLevel {
  return (
    RISK_LEVEL[riskKey(nivel)] ?? {
      label: has(nivel) ? (nivel as string) : "—",
      variant: "secondary",
    }
  );
}

/** O nível mais severo entre as linhas de um conceito — é ele que manda no
 *  badge do cabeçalho, porque o cabeçalho fechado é tudo que o leitor vê. */
function piorRisco(linhas: CommitteeRisco[]): CommitteeRisco | undefined {
  for (const nivel of ["alto", "medio", "baixo"]) {
    const linha = linhas.find((l) => riskKey(l.nivel) === nivel);
    if (linha) return linha;
  }
  return undefined;
}

interface RiscosProps {
  conceitos: Conceito[];
  riscosPorConceito: Map<number, CommitteeRisco[]>;
  orfaos: CommitteeRisco[];
  chavesRecomendados: string[];
  /** O título da seção, quando o layout dá outro. */
  titulo?: string;
}

/** Riscos e restrições regulatórias POR OPORTUNIDADE: um card accordion por
    conceito com risco registrado (fechado mostra o risco regulatório clampado;
    aberto revela mercado, técnico e mitigação). Riscos que não casam com
    conceito nenhum são de conceitos eliminados antes da matriz — rendem em
    bloco próprio, nunca somem. */
function RisksByOpportunity({
  conceitos,
  riscosPorConceito,
  orfaos,
  chavesRecomendados,
  titulo = "Riscos e restrições regulatórias por oportunidade",
}: RiscosProps) {
  const comRisco = conceitos
    .map((c, i) => ({ c, i, linhas: riscosPorConceito.get(i) ?? [] }))
    .filter(({ linhas }) => linhas.length > 0);
  if (comRisco.length === 0 && orfaos.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>{titulo}</VizHeading>
      {/* Duas colunas (mesma régua dos outros grids desta tela): a lista de uma
          coluna empurrava os seis conceitos para fora da dobra, e o risco de um
          se lê comparando com o do outro. */}
      <div className="grid gap-4 sm:grid-cols-2">
        {comRisco.map(({ c, i, linhas }) => {
          const rank = num(c.rank) ?? i + 1;
          const chave = conceptKey(c.nome);
          const recomendada = chavesRecomendados.some(
            (k) => k !== "" && (k === chave || k.includes(chave) || chave.includes(k)),
          );
          const badge = riskLevel(piorRisco(linhas)?.nivel);
          return (
            <ExpandableCard
              key={`${c.nome}-${i}`}
              marker="number"
              /* Título em linha própria, os dois badges numa fileira de
                 metadados ABAIXO dele — status do conceito primeiro, severidade
                 depois. O marcador ocupa uma coluna fixa e o texto corre na
                 coluna ao lado. */
              header={
                <div className="flex items-start gap-2">
                  <span className={cn("flex h-6 w-6 shrink-0 items-center text-xl font-bold leading-none tabular-nums", rank === 1 ? "text-primary" : "text-muted-foreground/50")}>
                    {rank}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <h3 className="text-base font-semibold text-foreground">{text(c.nome)}</h3>
                    {(recomendada || badge.label !== "—") && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {recomendada && <Badge variant="success">Recomendada</Badge>}
                        {badge.label !== "—" && (
                          <Badge variant={badge.variant}>
                            {badge.icon && <badge.icon aria-hidden="true" />}
                            Risco {badge.label.toLowerCase()}
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              }
            >
              {(open) => (
                <div className="flex flex-col gap-3">
                  {linhas.map((r, j) => (
                    <div key={`${r.conceito}-${j}`} className={cn("flex flex-col gap-1.5", j > 0 && "border-t border-border/50 pt-3")}>
                      {has(r.regulatorio) && (
                        <TermPair term="Regulatório" className={cn(!open && "line-clamp-2")}>
                          {text(r.regulatorio)}
                        </TermPair>
                      )}
                      {open && has(r.mercado) && <TermPair term="Mercado">{text(r.mercado)}</TermPair>}
                      {open && has(r.tecnico) && (
                        <TermPair term="Técnico/operacional">{text(r.tecnico)}</TermPair>
                      )}
                      {open && has(r.mitigacao) && <TermPair term="Mitigação">{text(r.mitigacao)}</TermPair>}
                    </div>
                  ))}
                </div>
              )}
            </ExpandableCard>
          );
        })}
      </div>
      {orfaos.length > 0 && (
        <Section
          flat
          icon={ShieldAlert}
          iconClass="text-destructive/70"
          title="Riscos de conceitos descartados antes da priorização"
        >
          <ul className="flex flex-col gap-2">
            {orfaos.map((r, i) => (
              <TermPair as="li" key={`${r.conceito}-${i}`} term={text(r.conceito)} separator="—">
                {has(r.regulatorio) ? text(r.regulatorio) : null}
              </TermPair>
            ))}
          </ul>
        </Section>
      )}
    </section>
  );
}

export const riscosPorOportunidade = modulo<Dados, RiscosProps>({
  rotulo: "Riscos por oportunidade",
  secao: "riscos",
  aba: "recomendacao",
  componente: RisksByOpportunity,
  adapter: (entrada) => {
    const { limpo } = entrada;
    const riscoLinhas = list(limpo.riscos?.por_conceito).filter((r) => has(r.conceito));
    if (riscoLinhas.length === 0) return null;
    const conceitos = conceitosDe(entrada);
    /* Join por oportunidade: cada conceito recebe suas linhas de risco; as que
       não casam com conceito nenhum (o eliminado pelo validator tem risco
       registrado mas não entra no mapa) vão para o bloco de órfãos. */
    const chaves = conceitos.map((c) => conceptKey(c.nome));
    const riscosPorConceito = new Map<number, CommitteeRisco[]>();
    const orfaos: CommitteeRisco[] = [];
    for (const r of riscoLinhas) {
      const k = conceptKey(r.conceito);
      const i = chaves.findIndex((c) => c !== "" && (c === k || c.includes(k) || k.includes(c)));
      if (i === -1) orfaos.push(r);
      else riscosPorConceito.set(i, [...(riscosPorConceito.get(i) ?? []), r]);
    }
    const chavesRecomendados = recomendadosDe(entrada).map((r) => conceptKey(r.conceito));
    return { conceitos, riscosPorConceito, orfaos, chavesRecomendados };
  },
});

/* ── 2 · Mapa de oportunidades ───────────────────────────────────────────── */

type Grade = ReturnType<typeof orderCommitteeMatrix>;

/** A matriz abre a aba: é a conta que ordena o campo de conceitos. A grade
    nasce na ordem canônica que a receita pede ao modelo (Setorial na frente) e
    é exibida na ordem de leitura das lentes — a MESMA dos chips nos cards do
    mapa. Só com grade substancial; senão o módulo de critérios assume. */
export const matrizDePriorizacao = modulo<Dados, { grade: Grade; substancial: boolean }>({
  rotulo: "Matriz de priorização",
  secao: "decisao.matriz",
  aba: "mapa",
  componente: ({ grade, substancial }) =>
    substancial && grade.criterios.length > 0 ? (
      <PriorityMatrix
        title="Ranking de conceito"
        rowLabel="Conceito"
        criterios={grade.criterios}
        matriz={grade.matriz}
      />
    ) : null,
  adapter: (entrada) => {
    const { criterios, matriz, matrixSubstantial } = decisaoDe(entrada);
    if (matriz.length === 0) return null;
    return { grade: orderCommitteeMatrix(criterios, matriz), substancial: matrixSubstantial };
  },
});

export const criteriosDePriorizacao = modulo<Dados, { grade: Grade; gradeVisivel: boolean }>({
  rotulo: "Critérios de priorização",
  secao: "decisao.criterios",
  aba: "mapa",
  componente: ({ grade, gradeVisivel }) =>
    gradeVisivel ? null : <CriteriaChips title="Critérios de priorização" criterios={grade.criterios} />,
  adapter: (entrada) => {
    const { criterios, matriz, matrixSubstantial } = decisaoDe(entrada);
    if (criterios.length === 0) return null;
    return { grade: orderCommitteeMatrix(criterios, matriz), gradeVisivel: matrixSubstantial };
  },
});

/** Chips das notas 1-5 por lente — a pontuação resumida da oportunidade.
    Ordem única com o export .md: COMMITTEE_LENS_ORDER (lib/readout).
    O fundo é o MESMO heat da matriz de priorização (`heatBg`), na cor
    categórica do conceito: estas notas SÃO a linha daquele conceito na grade.
    Por isso a régua (`escala`) vem do conjunto de TODOS os conceitos. */
function LensChips({
  lentes,
  cor,
  escala,
}: {
  lentes: CommitteeLentes;
  cor: string;
  escala: { min: number; max: number };
}) {
  const chips = COMMITTEE_LENS_ORDER
    .map(([key, label]): { label: string; valor: number | null } => ({
      label,
      valor: num(lentes[key]),
    }))
    .filter((c): c is { label: string; valor: number } => c.valor !== null);
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {chips.map((c) => (
        <MetricChip key={c.label} label={c.label} tint={heatBg(c.valor, escala.min, escala.max, cor)}>
          {c.valor}
        </MetricChip>
      ))}
    </div>
  );
}

/** Impacto e esforço do conceito (0-100) em barra, na cor categórica dele. A
    régua é a declarada pela receita (0-100), não o máximo observado. */
function AxisBars({ impacto, esforco, cor }: { impacto: number | null; esforco: number | null; cor: string }) {
  const linhas = [
    { label: "Impacto", valor: impacto },
    { label: "Esforço", valor: esforco },
  ].filter((l): l is { label: string; valor: number } => l.valor !== null);
  if (linhas.length === 0) return null;
  return (
    <div className="flex w-fit flex-col gap-1.5 rounded-md bg-muted/30 px-3 py-2">
      {linhas.map((l) => (
        <div key={l.label} className="flex items-center gap-3">
          <span className="w-14 shrink-0 text-[11px] text-muted-foreground">{l.label}</span>
          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.min(100, Math.max(0, l.valor))}%`,
                background: cor,
              }}
            />
          </div>
          <span className="w-7 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
            {fmtNum(l.valor)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Card de conceito expansível: fechado mostra rank, nome, score, a síntese do
    conceito (2 linhas) e o próximo passo; aberto revela a síntese na íntegra,
    a justificativa, maturidade/sizing, as lentes com o heat da matriz, as
    barras de impacto/esforço e o parceiro sugerido. O marcador é o CatDot — o
    MESMO bullet do ranking, do scatter e da matriz. */
function ConceptCard({
  c,
  fallbackRank,
  escalaLentes,
}: {
  c: Conceito;
  fallbackRank: number;
  escalaLentes: { min: number; max: number };
}) {
  const rank = num(c.rank) ?? fallbackRank;
  const score = num(c.score);
  const impacto = num(c.impacto);
  const esforco = num(c.esforco);
  const isTop = rank === 1;
  // O CatDot indexa em 0 e imprime `index + 1`: o rank sai igual, e a cor casa
  // com a linha do mesmo conceito na matriz (que usa o índice da linha).
  const cor = catColor(rank - 1);
  return (
    <ExpandableCard
      className={cn(isTop && "border-primary/40")}
      marker="dot"
      header={
        <div className="flex items-start gap-2">
          <CatDot index={rank - 1} className="mt-0.5" />
          <h3 className="flex-1 text-base font-semibold text-foreground">{text(c.nome)}</h3>
          {score !== null && (
            <Badge variant={isTop ? "success" : "secondary"} size="2xs" className="shrink-0">
              Nota {score}
            </Badge>
          )}
        </div>
      }
    >
      {(open) => (
        <div className="flex flex-col gap-2.5">
          {has(c.conceito) && (
            <p className={cn("text-sm leading-relaxed text-muted-foreground", !open && "line-clamp-2")}>
              {/* Fechado, sem chip: o texto está cortado em duas linhas e o
                  chip apontaria para a fonte de um trecho que o leitor não
                  chegou a ler. Mesma regra do card de processo. */}
              {open ? <TextoComFontes>{c.conceito}</TextoComFontes> : cleanRefs(text(c.conceito) ?? "")}
            </p>
          )}
          {has(c.justificativa) && (
            <TermPair term="Por que" className={cn(!open && "hidden")}>
              <TextoComFontes>{c.justificativa}</TextoComFontes>
            </TermPair>
          )}
          {/* Maturidade e sizing são PROSA, não medida: como rótulo em negrito
              seguem a mesma forma de "Por que" e "Parceiro sugerido". */}
          {(has(c.maturidade) || has(c.sizing)) && (
            <div className={cn("flex flex-col gap-1 border-t border-border/50 pt-2.5", !open && "hidden")}>
              {has(c.maturidade) && <TermPair term="Maturidade">{text(c.maturidade)}</TermPair>}
              {has(c.sizing) && (
                <TermPair term="Sizing">
                  <TextoComFontes>{c.sizing}</TextoComFontes>
                </TermPair>
              )}
            </div>
          )}
          {/* Notas e eixos juntos, nesta ordem: as seis lentes são a conta, as
              duas barras são o resumo dela. */}
          {c.lentes && (
            <div className={cn(!open && "hidden")}>
              <LensChips lentes={c.lentes} cor={cor} escala={escalaLentes} />
            </div>
          )}
          {(impacto !== null || esforco !== null) && (
            <div className={cn(!open && "hidden")}>
              <AxisBars impacto={impacto} esforco={esforco} cor={cor} />
            </div>
          )}
          {has(c.parceiro_sugerido) && (
            <TermPair term="Parceiro sugerido" className={cn("text-xs", !open && "hidden")}>
              {text(c.parceiro_sugerido)}
            </TermPair>
          )}
          {has(c.proximo_passo) && (
            <LabeledBlock layout="side" label="Próximo passo">
              {text(c.proximo_passo)}
            </LabeledBlock>
          )}
        </div>
      )}
    </ExpandableCard>
  );
}

interface CartoesProps {
  conceitos: Conceito[];
  escalaLentes: { min: number; max: number };
}

export const cartoesDeOportunidade = modulo<Dados, CartoesProps>({
  rotulo: "Cards de oportunidade",
  secao: "conceitos",
  aba: "mapa",
  componente: ({ conceitos, escalaLentes }) => (
    <div className="flex flex-col gap-4">
      {conceitos.map((c, i) => (
        <ConceptCard key={`${c.nome}-${i}`} c={c} fallbackRank={i + 1} escalaLentes={escalaLentes} />
      ))}
    </div>
  ),
  adapter: (entrada) => {
    const conceitos = conceitosDe(entrada);
    if (conceitos.length === 0) return null;
    // Régua do heat dos chips de lente: min–max sobre as notas de TODOS os
    // conceitos, que é o mesmo conjunto da grade. Assim a nota 5 tem o mesmo
    // tom no card e na matriz. Conjunto vazio devolve min ≥ max, e o `heatBg`
    // já trata isso não pintando nada.
    const notas = conceitos.flatMap((c) =>
      COMMITTEE_LENS_ORDER.map(([k]) => num(c.lentes?.[k])).filter((v): v is number => v !== null),
    );
    return { conceitos, escalaLentes: { min: Math.min(...notas), max: Math.max(...notas) } };
  },
});

export const eliminados = modulo<Dados, { eliminados: Dados["decisao"]["eliminados"] }>({
  rotulo: "Descartados fora do mapa",
  secao: "decisao.eliminados",
  aba: "mapa",
  componente: ({ eliminados }) => (
    <Section
      flat
      icon={XCircle}
      iconClass="text-destructive/70"
      title="Descartados por restrição regulatória (fora do mapa)"
    >
      <BulletList
        items={list(eliminados).map((e) =>
          has(e.motivo) ? `${text(e.conceito)} — ${text(e.motivo)}` : (text(e.conceito) as string),
        )}
      />
    </Section>
  ),
  adapter: (entrada) => {
    const { eliminados } = decisaoDe(entrada);
    return eliminados.length > 0 ? { eliminados } : null;
  },
});

/** O scatter impacto × esforço (eixo x invertido — menos esforço à direita)
    FECHA a aba: a leitura por quadrante do mesmo campo, para quem desce até
    ela. É a segunda leitura do ranking, que aqui não tem barras. */
export const dispersaoImpactoEsforco = modulo<Dados, { points: ReturnType<typeof scatterPointsEsforco> }>({
  rotulo: "Mapa impacto × esforço",
  secao: "decisao.ranking",
  aba: "mapa",
  componente: ({ points }) =>
    points.length >= 2 ? (
      <ScatterMatrix
        points={points}
        title="Matriz de priorização impacto × esforço"
        xLabel="Esforço"
        xAxisCaption="← Mais esforço · Menos esforço →"
        quadrantLabels={{
          tl: "Grandes apostas",
          tr: "Ganhos rápidos",
          bl: "Baixa prioridade",
          br: "Reavaliar",
        }}
      />
    ) : null,
  adapter: (entrada) => {
    const { ranking } = decisaoDe(entrada);
    return ranking.length > 0 ? { points: scatterPointsEsforco(ranking) } : null;
  },
});

/* ── 3 · Processo ────────────────────────────────────────────────────────── */

/** Card accordion de texto longo — o shell do contexto E do percurso. Um
 * componente só porque o CONTRATO é o mesmo nos dois: `marker="icon"`, fechado
 * clampa 2 linhas, aberto entrega o texto inteiro. `format` é a única coisa
 * que varia: markdown (campos do brief) ou paragraphs (resumo de fase, que
 * vem em bloco corrido e `toParagraphs` separa). */
function ProseCard({
  icon,
  iconClass,
  title,
  body,
  format = "markdown",
}: {
  icon: ComponentType<{ className?: string }>;
  iconClass?: string;
  title: string;
  body: string;
  format?: "markdown" | "paragraphs";
}) {
  const paragrafos = useMemo(
    () => (format === "paragraphs" ? toParagraphs(body) : []),
    [body, format],
  );
  // Fechado sempre mostra texto puro: markdown clampado em 2 linhas renderiza
  // meio negrito e meia bullet, e o corte fica mais visível que o conteúdo.
  const previa = format === "paragraphs" ? paragrafos[0] : body;
  return (
    <ExpandableCard marker="icon" header={<SectionHeader icon={icon} iconClass={iconClass} title={title} />}>
      {(open) => {
        if (!open) {
          /* Fechado, sem chip: a prévia é um recorte de duas linhas e o chip
             cairia no meio de uma frase cortada. */
          return (
            <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
              {cleanRefs(previa ?? "")}
            </p>
          );
        }
        if (format === "markdown") return <Prose>{body}</Prose>;
        return (
          <div className="flex flex-col gap-3">
            {paragrafos.map((p, i) => (
              <p key={`${i}-${p.slice(0, 24)}`} className="text-sm leading-relaxed text-muted-foreground">
                <TextoComFontes>{p}</TextoComFontes>
              </p>
            ))}
          </div>
        );
      }}
    </ExpandableCard>
  );
}

/** Card accordion de lista: a badge do canto traz o total de itens; fechado
    mostra os 2 primeiros, aberto mostra todos. */
function ContextListCard({
  icon,
  iconClass,
  title,
  items,
}: {
  icon: ComponentType<{ className?: string }>;
  iconClass?: string;
  title: string;
  items: string[];
}) {
  return (
    <ExpandableCard
      marker="icon"
      count={items.length}
      header={<SectionHeader icon={icon} iconClass={iconClass} title={title} />}
    >
      {(open) => <BulletList items={open ? items : items.slice(0, 2)} />}
    </ExpandableCard>
  );
}

interface EnquadramentoProps {
  comoPodemos?: string;
  mercado?: string;
  criterios: string[];
  restricoes: string[];
  members: ReadoutMeta["members"];
}

/** O brief que enquadra a decisão (aba Processo). O "Como podemos" NÃO é
    accordion: é o reenquadramento que a leitura setorial produziu — esconder
    atrás de um clique inverteria o propósito. O card "Desafio qualificado"
    saiu em 2026-08-12: dizia em prosa longa o mesmo que o "Como podemos". O
    campo continua no contrato e no `.md`; só não ocupa mais a tela. */
function ContextCards({ comoPodemos, mercado, criterios, restricoes, members }: EnquadramentoProps) {
  return (
    <section className="flex flex-col gap-4">
      <VizHeading>Reenquadramento do desafio</VizHeading>
      {comoPodemos && (
        <p className="border-l-2 border-accent/30 pl-4 text-base font-medium leading-snug text-foreground">
          {comoPodemos}
        </p>
      )}
      <AccordionList>
        {mercado && <ProseCard icon={Building2} title="Contexto de mercado" body={mercado} />}
        {criterios.length > 0 && (
          <ContextListCard icon={CheckCircle2} iconClass="text-emerald-600" title="Critérios de sucesso" items={criterios} />
        )}
        {restricoes.length > 0 && (
          <ContextListCard icon={AlertTriangle} iconClass="text-amber-600" title="Restrições críticas" items={restricoes} />
        )}
      </AccordionList>
      {/* Quem examinou o desafio fecha o CONTEXTO, no fim do grupo, para não
          partir o brief ao meio. Mesmo recuo das linhas da lista acima. */}
      {members.length > 0 && (
        <div className={ACCORDION_LIST_INSET}>
          <AgentsChips members={members} />
        </div>
      )}
    </section>
  );
}

export const enquadramento = modulo<Dados, EnquadramentoProps>({
  rotulo: "Reenquadramento do desafio",
  secao: "brief",
  aba: "contexto",
  componente: ContextCards,
  adapter: ({ limpo }) => {
    const brief = limpo.brief ?? ({} as Dados["brief"]);
    const members = list(limpo.meta?.members).filter((m) => has(m.name));
    const criterios = cleanList(brief.criterios_sucesso);
    const restricoes = cleanList(brief.restricoes_criticas);
    // `desafio_qualificado` saiu da conta junto com o card que o mostrava.
    const vivo =
      members.length > 0 ||
      has(brief.como_podemos) ||
      has(brief.contexto_de_mercado) ||
      criterios.length > 0 ||
      restricoes.length > 0;
    if (!vivo) return null;
    return {
      comoPodemos: text(brief.como_podemos),
      mercado: text(brief.contexto_de_mercado),
      criterios,
      restricoes,
      members,
    };
  },
});

/** As fases do percurso na ordem em que a sessão as produz, com o ícone e o
 *  título de cada uma. Tabela, e não seis blocos escritos à mão: a MESMA lista
 *  decide se o módulo aparece e o que ele renderiza. */
const FASES_BASTIDORES: {
  key: keyof CommitteeBastidores;
  icon: ComponentType<{ className?: string }>;
  title: string;
}[] = [
  { key: "leitura_setorial", icon: Building2, title: "Leitura setorial e contexto competitivo" },
  { key: "voz_cliente", icon: Users, title: "Voz do cliente: grupos e dores" },
  { key: "inventario_conceitos", icon: ListOrdered, title: "Inventário de conceitos gerados" },
  // Balões, não aspas: `Quote` impresso em PDF virava "99" colado ao título.
  { key: "pressao", icon: MessagesSquare, title: "Crítica e pressão (anonimizada)" },
  { key: "viabilidade", icon: Gauge, title: "Análise de viabilidade: sizing e modelos" },
  { key: "parcerias", icon: Handshake, title: "Mapeamento de parcerias e ecossistema" },
];

interface PercursoProps {
  fases: { key: keyof CommitteeBastidores; icon: ComponentType<{ className?: string }>; title: string; body: string }[];
  premissas: string[];
}

/** O percurso: o que cada fase produziu, numa AccordionList (filete entre
    itens), fechada pelas premissas críticas — mais uma faceta de "como isto
    foi feito". Ícone NEUTRO na premissa: declarada é documentação, não alerta. */
function PercursoDoComite({ fases, premissas }: PercursoProps) {
  return (
    <AccordionList>
      {fases.map((f) => (
        <ProseCard key={f.key} icon={f.icon} title={f.title} body={f.body} format="paragraphs" />
      ))}
      {premissas.length > 0 && (
        <ContextListCard icon={ShieldAlert} title="Premissas críticas declaradas" items={premissas} />
      )}
    </AccordionList>
  );
}

export const percursoDoComite = modulo<Dados, PercursoProps>({
  rotulo: "Percurso do comitê",
  secao: "bastidores",
  aba: "contexto",
  componente: PercursoDoComite,
  adapter: ({ raw, limpo }) => {
    const bastidores = limpo.bastidores ?? ({} as CommitteeBastidores);
    // O corpo vem CRU: a prosa das fases é onde a citação mora, e o chip nasce dela.
    const fases = FASES_BASTIDORES.filter((f) => has(bastidores[f.key])).map((f) => ({
      ...f,
      body: text(raw.bastidores?.[f.key])!,
    }));
    // Cru também: a premissa crítica é onde a citação mais aparece nesta aba.
    const premissas = cleanList(raw.riscos?.premissas_criticas);
    return fases.length > 0 || premissas.length > 0 ? { fases, premissas } : null;
  },
});
