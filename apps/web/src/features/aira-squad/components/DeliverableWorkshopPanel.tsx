/**
 * DeliverableWorkshopPanel — readout do workshop de co-criação. // @mock
 *
 * Simula o entregável final do Time de Workshop de Co-Criação para o desafio
 * "Como tornar a logística reversa de retornáveis mais atrativa para o
 * consumidor?" (bebidas não alcoólicas). A estrutura segue o readout de
 * facilitação: a síntese vem primeiro (é o que a maioria lê), depois o
 * inventário de ideias, a priorização, os protótipos e o plano de ação.
 */

import type { ReactNode } from "react";
import {
  ArrowRight,
  CalendarPlus,
  Check,
  Scale,
  Smartphone,
  Sparkles,
  Square,
  Store,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import { cn } from "@/lib/utils";
import { expertAvatarSrc } from "../lib/expert-avatar";
import { squadFinalDeliverable } from "../lib/squad";
import type { Expert, ExpertSquad } from "../types";

/* ── Conteúdo simulado da sessão ── */

const CHALLENGE =
  "Como tornar a logística reversa de retornáveis mais atrativa para o consumidor?";
const SESSION_DATE = "12 jun 2026";

interface WorkshopIdea {
  id: string;
  /** Número do ponto na matriz e do chip no ranking. */
  rank: number;
  title: string;
  description: string;
  category: string;
  /** Avaliação do time em sessão (0 a 10). */
  potential: number;
  /** Posição na matriz (0 a 100, eixo horizontal). */
  viability: number;
  /** Posição na matriz (0 a 100, eixo vertical). */
  impact: number;
  premise: string;
  risks: string[];
  nextStep: string;
  expertIds: string[];
  recommended?: boolean;
}

const IDEAS: WorkshopIdea[] = [
  {
    id: "idea-pontos",
    rank: 1,
    title: "Programa de pontos na devolução",
    description:
      "Cada retornável devolvido soma pontos que viram desconto, brinde ou crédito no app.",
    category: "Experiência do consumidor",
    potential: 9,
    viability: 72,
    impact: 88,
    premise: "Recompensa visível na hora muda o hábito de descarte.",
    risks: ["Custo do programa por embalagem", "Fraude no registro de devoluções"],
    nextStep: "Testar o protótipo do app com 20 consumidores.",
    expertIds: ["facilitador", "catalisador-criativo"],
    recommended: true,
  },
  {
    id: "idea-coleta",
    rank: 2,
    title: "Pontos de coleta no varejo",
    description:
      "Estações de devolução visíveis no caminho de compra, em mercados e lojas de conveniência.",
    category: "Operação no varejo",
    potential: 8,
    viability: 78,
    impact: 78,
    premise: "Conveniência pesa mais que recompensa na decisão de devolver.",
    risks: ["Espaço físico nas lojas", "Custo de coleta e higienização"],
    nextStep: "Mapear a viabilidade com 10 lojas parceiras.",
    expertIds: ["especialista-de-viabilidade", "estrategista-de-negocio"],
  },
  {
    id: "idea-desconto",
    rank: 3,
    title: "Desconto na próxima compra",
    description: "Crédito automático aplicado no caixa quando a embalagem volta.",
    category: "Experiência do consumidor",
    potential: 8,
    viability: 86,
    impact: 44,
    premise: "Incentivo financeiro direto gera adesão imediata.",
    risks: ["Pressão na margem por unidade", "Adesão dura só enquanto há desconto"],
    nextStep: "Simular o impacto na margem com o financeiro.",
    expertIds: ["avaliador-critico", "facilitador"],
  },
  {
    id: "idea-educacao",
    rank: 4,
    title: "Educação ambiental no ponto de venda",
    description:
      "Campanhas na loja mostrando o caminho da embalagem e o efeito de cada devolução.",
    category: "Comunicação",
    potential: 7,
    viability: 44,
    impact: 38,
    premise: "Propósito sustenta o hábito depois do incentivo inicial.",
    risks: ["Percepção de greenwashing", "Efeito difícil de medir isolado"],
    nextStep: "Testar 3 mensagens em grupos focais.",
    expertIds: ["pesquisador-de-design", "analisador-de-padroes"],
  },
  {
    id: "idea-comunidade",
    rank: 5,
    title: "Comunidade de retornadores",
    description:
      "Rede de consumidores engajados, com metas coletivas e desafios por bairro.",
    category: "Comunidade",
    potential: 6,
    viability: 38,
    impact: 62,
    premise: "Pertencimento mantém o comportamento no longo prazo.",
    risks: ["Engajamento baixo no início", "Custo contínuo de moderação"],
    nextStep: "Validar o interesse nas entrevistas da fase 1.",
    expertIds: ["catalisador-criativo", "pesquisador-de-design"],
  },
];

const RECOMMENDED = IDEAS.find((idea) => idea.recommended) ?? IDEAS[0];

const CONVERGENCES = [
  "Conveniência decide a adesão: o ponto de devolução precisa estar no caminho real do consumidor.",
  "O incentivo precisa ser percebido na hora da devolução, não só no extrato do programa.",
  "O varejo é parceiro da solução, não apenas canal de coleta.",
];

const DIVERGENCES = [
  {
    topic: "Resgate imediato ou acumulado",
    text: "Usuário Consumidor defende a recompensa na hora da devolução; Especialista em Tendências aposta no acúmulo para criar recorrência. O protótipo do app testa os dois formatos.",
  },
  {
    topic: "Comunidade de retornadores",
    text: "Inovador Criativo vê um motor orgânico de engajamento; o Cliente questiona o custo de moderação. Ficou fora do piloto e permanece no radar.",
  },
];

const INSIGHTS = [
  {
    expertId: "pesquisador-de-design",
    text: "Devolver embalagem hoje é percebido como esforço sem recompensa, não como gesto ambiental.",
  },
  {
    expertId: "especialista-de-viabilidade",
    text: "A operação de logística reversa já existe na cadeia; o gargalo está na última etapa, com o consumidor.",
  },
  {
    expertId: "avaliador-critico",
    text: "Gamificação engaja o público de 18 a 34 anos, o mesmo que mais consome bebidas em embalagem retornável.",
  },
  {
    expertId: "estrategista-de-negocio",
    text: "O varejo cede espaço quando a iniciativa gera fluxo de loja; o argumento ambiental sozinho não fecha a conta.",
  },
  {
    expertId: "catalisador-criativo",
    text: "Sustentabilidade agrega valor à marca, mas não substitui o incentivo direto. As duas mensagens precisam andar juntas.",
  },
];

const PROTOTYPES = [
  {
    icon: Smartphone,
    title: "App de pontos e resgate",
    description:
      "Registra a devolução, soma pontos e libera o resgate na hora ou acumulado.",
    hypothesis:
      "Resgate imediato aumenta a intenção de devolver mais que o acúmulo de pontos.",
  },
  {
    icon: Store,
    title: "Ponto de coleta inteligente",
    description:
      "Estação no varejo que lê a embalagem, dá feedback na hora e credita os pontos no app.",
    hypothesis: "Estar no caminho de compra aumenta a frequência de devolução.",
  },
];

const PLAN_PHASES = [
  {
    name: "Fase 1 · Pesquisa",
    period: "Semanas 1 e 2",
    activities: [
      "Entrevistas com 20 consumidores sobre o hábito de devolução",
      "Pesquisa quantitativa com 200 respondentes",
      "Mapeamento de viabilidade com 10 lojas parceiras",
    ],
  },
  {
    name: "Fase 2 · Prototipagem",
    period: "Semanas 3 e 4",
    activities: [
      "Refinamento dos 2 conceitos com os achados da pesquisa",
      "Narrativas de uso por perfil de consumidor",
      "Validação interna com os stakeholders de varejo",
    ],
  },
  {
    name: "Fase 3 · Validação",
    period: "Semanas 5 a 8",
    activities: [
      "Teste moderado com 15 pessoas por conceito",
      "Iteração quinzenal com base no feedback",
      "Recomendação final ao comitê executivo",
    ],
  },
];

const NEXT_30_DAYS = [
  "Agendar a rodada de entrevistas com consumidores",
  "Levar o mapa de viabilidade às 10 lojas parceiras",
  "Preparar o roteiro de teste dos 2 protótipos",
  "Marcar o checkpoint de margem com o financeiro",
];

// Quadrantes da matriz (eixo x = viabilidade, y = impacto). `cell` posiciona o
// fundo do quarto; `bg` dá cor distinta por quadrante (convenção: verde = fazer,
// azul = ganho rápido, âmbar = aposta, rosa = reavaliar).
const MATRIX_QUADRANTS = [
  { label: "Apostas", className: "left-3 top-2", cell: "left-0 top-0", bg: "bg-amber-500/10" },
  { label: "Prioritárias", className: "right-3 top-2 text-success", cell: "right-0 top-0", bg: "bg-emerald-500/10" },
  { label: "Reavaliar", className: "left-3 bottom-2", cell: "left-0 bottom-0", bg: "bg-rose-500/10" },
  { label: "Ganhos rápidos", className: "right-3 bottom-2", cell: "right-0 bottom-0", bg: "bg-blue-500/10" },
];

// Cor por ideia (pelo rank) — mesma cor no ponto da matriz, no número do
// ranking e nas barras, p/ ligar as duas leituras de relance.
const PRIORITY_PALETTE: Record<number, { chip: string; bar: string }> = {
  1: { chip: "bg-teal-600", bar: "bg-teal-500" },
  2: { chip: "bg-blue-600", bar: "bg-blue-500" },
  3: { chip: "bg-violet-600", bar: "bg-violet-500" },
  4: { chip: "bg-amber-600", bar: "bg-amber-500" },
  5: { chip: "bg-rose-600", bar: "bg-rose-500" },
};

interface DeliverableWorkshopPanelProps {
  squad: ExpertSquad;
  experts: Expert[];
}

export function DeliverableWorkshopPanel({ squad, experts }: DeliverableWorkshopPanelProps) {
  const final = squadFinalDeliverable(squad, experts);
  const lead = experts.find((e) => e.id === squad.leadId);
  const sessionProfiles = squad.members
    .map((member) => experts.find((e) => e.id === member.expertId))
    .filter((e): e is Expert => !!e);

  return (
    <ScrollArea className="h-full min-h-0">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 p-6 pb-12">
        {/* Cabeçalho do documento — desafio, escopo e autoria */}
        <header className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-xs text-muted-foreground">
              {final?.skill.name ?? "Soluções do Workshop"}
            </p>
            <Heading variant="h3" as="h1">
              Retornáveis mais atrativos
            </Heading>
          </div>
          <div className="flex flex-col gap-2 border-l-2 border-accent/40 pl-3">
            <p className="text-sm italic leading-relaxed text-foreground/80">
              “{CHALLENGE}”
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <div className="flex -space-x-1.5">
              {sessionProfiles.map((expert) => (
                <img
                  key={expert.id}
                  src={expertAvatarSrc(expert)}
                  alt={expert.name}
                  title={expert.name}
                  className="size-6 rounded-full bg-muted ring-2 ring-background"
                />
              ))}
            </div>
            <span>
              Consolidado por{" "}
              <span className="text-foreground/80">{lead?.name ?? "o lead do squad"}</span>
              {" · "}
              {sessionProfiles.length} experts na sessão · {SESSION_DATE}
            </span>
          </div>
        </header>

        <Tabs defaultValue="sintese" className="w-full">
          <TabsList variant="underline" size="sm" overflow="scroll" className="w-full">
            <TabsTrigger value="sintese">Síntese</TabsTrigger>
            <TabsTrigger value="ideias">Ideias</TabsTrigger>
            <TabsTrigger value="priorizacao">Priorização</TabsTrigger>
            <TabsTrigger value="prototipos">Protótipos</TabsTrigger>
            <TabsTrigger value="plano">Plano de ação</TabsTrigger>
          </TabsList>

          {/* ── Síntese — o resumo que a maioria lê ── */}
          <TabsContent value="sintese" className="mt-5 flex flex-col gap-4">
            <Card className="flex flex-col gap-3 rounded-xl border-accent/30 bg-accent/5 p-5">
              <p className="flex items-center gap-1.5 text-xs font-medium text-accent-foreground">
                <Sparkles className="size-3.5" />
                Conceito recomendado
              </p>
              <div className="flex flex-col gap-1">
                <h3 className="text-base font-semibold text-foreground">
                  {RECOMMENDED.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Venceu por unir o incentivo imediato que o consumidor pede à
                  recorrência que o negócio precisa. Depende dos pontos de coleta no
                  varejo, por isso as duas ideias seguem juntas para a validação.
                </p>
              </div>
              <div className="flex items-start gap-2 border-t border-accent/20 pt-3 text-sm">
                <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-accent-foreground" />
                <p className="text-foreground/90">
                  <span className="font-medium">Primeira ação:</span> validar o
                  protótipo do app com 20 consumidores nas próximas 2 semanas.
                </p>
              </div>
            </Card>

            <div className="grid gap-4 md:grid-cols-2">
              <Card className="flex flex-col gap-3 rounded-xl border-border/50 p-5">
                <h3 className="text-sm font-medium text-foreground">
                  Onde o squad converge
                </h3>
                <ul className="flex flex-col gap-2.5">
                  {CONVERGENCES.map((item) => (
                    <li key={item} className="flex gap-2 text-sm text-muted-foreground">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
                      <span className="leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card className="flex flex-col gap-3 rounded-xl border-border/50 p-5">
                <h3 className="text-sm font-medium text-foreground">
                  Onde o squad diverge
                </h3>
                <ul className="flex flex-col gap-3">
                  {DIVERGENCES.map((item) => (
                    <li key={item.topic} className="flex gap-2 text-sm">
                      <Scale className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <span className="leading-relaxed text-muted-foreground">
                        <span className="font-medium text-foreground/90">
                          {item.topic}.
                        </span>{" "}
                        {item.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>

            <Card className="flex flex-col gap-3 rounded-xl border-border/50 p-5">
              <h3 className="text-sm font-medium text-foreground">Insights da sessão</h3>
              <ul className="flex flex-col gap-3">
                {INSIGHTS.map((insight) => {
                  const expert = experts.find((e) => e.id === insight.expertId);
                  return (
                    <li key={insight.text} className="flex gap-2.5 text-sm">
                      {expert && (
                        <img
                          src={expertAvatarSrc(expert)}
                          alt=""
                          title={expert.name}
                          className="mt-0.5 size-5 shrink-0 rounded-full bg-muted"
                        />
                      )}
                      <p className="leading-relaxed text-muted-foreground">
                        {expert && (
                          <span className="font-medium text-foreground/80">
                            {expert.name}:
                          </span>
                        )}{" "}
                        {insight.text}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </TabsContent>

          {/* ── Ideias — inventário completo, ordenado pelo potencial ── */}
          <TabsContent value="ideias" className="mt-5 flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Ordenadas pelo potencial avaliado em sessão. As duas primeiras seguem
              para a prototipação.
            </p>
            {IDEAS.map((idea) => (
              <Card key={idea.id} className="flex flex-col gap-4 rounded-xl border-border/50 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        {idea.title}
                      </h3>
                      {idea.recommended && (
                        <Badge variant="success" size="2xs">
                          Recomendada
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {idea.description}
                    </p>
                  </div>
                  <div className="flex w-28 shrink-0 flex-col gap-1">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[11px] text-muted-foreground">Potencial</span>
                      <span className="text-xs font-medium text-foreground">
                        {idea.potential}/10
                      </span>
                    </div>
                    <Meter value={idea.potential * 10} />
                  </div>
                </div>

                <div className="grid gap-4 border-t border-border/50 pt-4 sm:grid-cols-3">
                  <IdeaField label="Premissa">{idea.premise}</IdeaField>
                  <IdeaField label="Riscos">
                    <ul className="flex flex-col gap-0.5">
                      {idea.risks.map((risk) => (
                        <li key={risk} className="flex gap-1.5">
                          <span className="text-muted-foreground/60">•</span>
                          {risk}
                        </li>
                      ))}
                    </ul>
                  </IdeaField>
                  <IdeaField label="Próximo passo">{idea.nextStep}</IdeaField>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <Badge size="2xs">{idea.category}</Badge>
                  <div className="flex -space-x-1">
                    {idea.expertIds.map((id) => {
                      const expert = experts.find((e) => e.id === id);
                      if (!expert) return null;
                      return (
                        <img
                          key={expert.id}
                          src={expertAvatarSrc(expert)}
                          alt={expert.name}
                          title={expert.name}
                          className="size-5 rounded-full bg-muted ring-2 ring-card"
                        />
                      );
                    })}
                  </div>
                </div>
              </Card>
            ))}
          </TabsContent>

          {/* ── Priorização — matriz impacto × viabilidade + ranking ── */}
          <TabsContent value="priorizacao" className="mt-5 flex flex-col gap-4">
            <Card className="flex flex-col gap-4 rounded-xl border-border/50 p-5">
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-medium text-foreground">
                  Matriz de impacto e viabilidade
                </h3>
                <p className="text-sm text-muted-foreground">
                  Posição de cada ideia segundo a avaliação conjunta do squad.
                </p>
              </div>

              <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
                {/* Quadrante: eixo x = viabilidade, eixo y = impacto */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex gap-1.5">
                    <span className="flex items-center text-[10px] text-muted-foreground/70 [writing-mode:vertical-rl] rotate-180">
                      Impacto
                    </span>
                    <div className="relative h-72 flex-1 overflow-hidden rounded-xl border border-border/50 bg-muted/20">
                      {MATRIX_QUADRANTS.map((quadrant) => (
                        <div
                          key={`${quadrant.label}-bg`}
                          className={cn("absolute h-1/2 w-1/2", quadrant.cell, quadrant.bg)}
                        />
                      ))}
                      <div className="absolute bottom-3 left-1/2 top-3 w-px border-l border-dashed border-border" />
                      <div className="absolute left-3 right-3 top-1/2 h-px border-t border-dashed border-border" />

                      {MATRIX_QUADRANTS.map((quadrant) => (
                        <span
                          key={quadrant.label}
                          className={cn(
                            "absolute text-[10px] font-medium text-muted-foreground/60",
                            quadrant.className,
                          )}
                        >
                          {quadrant.label}
                        </span>
                      ))}

                      {IDEAS.map((idea) => (
                        <span
                          key={idea.id}
                          title={idea.title}
                          className={cn(
                            "absolute flex size-6 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full text-[10px] font-semibold text-white shadow-xs",
                            PRIORITY_PALETTE[idea.rank].chip,
                            idea.recommended && "ring-2 ring-foreground/40",
                          )}
                          style={{ left: `${idea.viability}%`, bottom: `${idea.impact}%` }}
                        >
                          {idea.rank}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="pl-4 text-center text-[10px] text-muted-foreground/70">
                    Viabilidade
                  </p>
                </div>

                {/* Ranking com as notas dos dois eixos */}
                <ol className="flex flex-col gap-3">
                  {IDEAS.map((idea) => (
                    <li key={idea.id} className="flex gap-2.5">
                      <span
                        className={cn(
                          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white",
                          PRIORITY_PALETTE[idea.rank].chip,
                          idea.recommended && "ring-2 ring-foreground/30",
                        )}
                      >
                        {idea.rank}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="truncate text-xs font-medium text-foreground">
                          {idea.title}
                        </p>
                        <AxisBar label="Impacto" value={idea.impact} barClass={PRIORITY_PALETTE[idea.rank].bar} />
                        <AxisBar label="Viabilidade" value={idea.viability} barClass={PRIORITY_PALETTE[idea.rank].bar} />
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <p className="border-t border-border/50 pt-3 text-xs leading-relaxed text-muted-foreground">
                As ideias 1 e 2 saem do quadrante prioritário direto para a
                prototipação. O desconto vira mecânica de resgate do programa de
                pontos; educação e comunidade ficam no radar para a próxima rodada.
              </p>
            </Card>
          </TabsContent>

          {/* ── Protótipos — os conceitos do quadrante prioritário ── */}
          <TabsContent value="prototipos" className="mt-5 flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Os 2 conceitos do quadrante prioritário viram protótipos para a rodada
              de validação com consumidores.
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              {PROTOTYPES.map((prototype) => (
                <Card
                  key={prototype.title}
                  className="flex flex-col gap-3 rounded-xl border-border/50 p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <prototype.icon className="size-4 text-muted-foreground" />
                      {prototype.title}
                    </h3>
                    <Badge variant="info" size="2xs">
                      Conceito inicial
                    </Badge>
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {prototype.description}
                  </p>
                  <div className="flex flex-col gap-1 rounded-lg bg-muted/30 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">
                      Hipótese em teste
                    </p>
                    <p className="text-xs leading-relaxed text-foreground/90">
                      {prototype.hypothesis}
                    </p>
                  </div>
                  <div className="flex h-32 items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 text-xs text-muted-foreground">
                    <prototype.icon className="size-3.5" />
                    Prévia disponível após a fase de prototipagem
                  </div>
                </Card>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Os conceitos são refinados na fase 2 e vão a teste moderado na fase 3
              do plano de ação.
            </p>
          </TabsContent>

          {/* ── Plano de ação — roadmap de 8 semanas + próximos 30 dias ── */}
          <TabsContent value="plano" className="mt-5 flex flex-col gap-4">
            <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
              <Card className="flex flex-col gap-4 rounded-xl border-border/50 p-5">
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-medium text-foreground">
                    Roadmap de validação
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    8 semanas até a recomendação final ao comitê executivo.
                  </p>
                </div>
                <ol className="flex flex-col">
                  {PLAN_PHASES.map((phase, index) => (
                    <li
                      key={phase.name}
                      className={cn(
                        "relative border-l-2 border-border/60 pl-5",
                        index < PLAN_PHASES.length - 1 ? "pb-5" : "pb-1",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute -left-[5px] top-1 size-2 rounded-full",
                          index === 0 ? "bg-accent-foreground" : "bg-border",
                        )}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-foreground">
                          {phase.name}
                        </p>
                        <Badge variant="outline" size="2xs">
                          {phase.period}
                        </Badge>
                      </div>
                      <ul className="mt-1.5 flex flex-col gap-1">
                        {phase.activities.map((activity) => (
                          <li
                            key={activity}
                            className="flex gap-1.5 text-xs text-muted-foreground"
                          >
                            <span className="text-muted-foreground/60">•</span>
                            {activity}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </Card>

              <Card className="flex h-fit flex-col gap-3 rounded-xl border-border/50 p-5">
                <h3 className="text-sm font-medium text-foreground">Próximos 30 dias</h3>
                <ul className="flex flex-col gap-2.5">
                  {NEXT_30_DAYS.map((action) => (
                    <li key={action} className="flex gap-2 text-sm text-muted-foreground">
                      <Square className="mt-1 size-3 shrink-0 text-muted-foreground/50" />
                      <span className="leading-relaxed">{action}</span>
                    </li>
                  ))}
                </ul>
                <Button className="mt-1 w-full" size="sm">
                  <CalendarPlus className="size-3.5" />
                  Agendar validação
                </Button>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </ScrollArea>
  );
}

/* ── Blocos de apoio ── */

function Meter({ value }: { value: number }) {
  return (
    <div className="h-1 overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full bg-accent-foreground/70"
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

function AxisBar({
  label,
  value,
  barClass = "bg-accent-foreground/50",
}: {
  label: string;
  value: number;
  barClass?: string;
}) {
  return (
    <div className="grid grid-cols-[64px_1fr_24px] items-center gap-1.5">
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", barClass)}
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="text-right text-[10px] text-muted-foreground">{value}</span>
    </div>
  );
}

function IdeaField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <div className="text-xs leading-relaxed text-foreground/90">{children}</div>
    </div>
  );
}
