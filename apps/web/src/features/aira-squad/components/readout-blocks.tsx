/**
 * readout-blocks — peças compartilhadas pelos entregáveis nativos das receitas
 * (ideation-workshop, decision-council, structured-debate).
 *
 * Cada receita tem seu schema e suas abas, mas o esqueleto é o mesmo: shell com
 * rolagem, cabeçalho (tema + contexto + autoria), banner de degradação, navbar
 * de abas que somem quando vazias, e blocos de conteúdo (recomendação amarela,
 * seções, campos, prosa em markdown, avatar-fallback). Centralizar aqui mantém
 * o visual e o tom idênticos entre as três e evita duplicação.
 */

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Award, Sparkles } from "lucide-react";
import { Card } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import { cn } from "@/lib/utils";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import type { ReadoutMeta } from "../lib/squad-engine";
import { avatarSrcByName } from "../lib/expert-avatar";
import {
  cleanRefs,
  has,
  initials,
  list,
  plural,
  premissasDoTexto,
  refsDoTexto,
  text,
} from "../lib/readout";
import { useReadoutPrint } from "./readout-print-context";
import { PremissaChip } from "./PremissaChip";
import { SourceChips } from "./SourceChips";

/** Wrapper com o escopo de paleta (.deliverable-readout) + rolagem. No modo
    print não há viewport: o conteúdo flui na página para o A4 paginar. */
export function ReadoutShell({
  children,
  fluxo = false,
}: {
  children: ReactNode;
  /** Sem viewport de rolagem e sem `h-full`: o documento flui na altura que
      tiver, e quem rola é o container de fora. É o que a prévia do bloco 4 do
      plano usa (2026-09-17), para não abrir uma rolagem dentro da rolagem do
      slide. Diferente do print, aqui as abas continuam abas. */
  fluxo?: boolean;
}) {
  const print = useReadoutPrint();
  if (print) {
    return (
      <div className="deliverable-readout readout-print bg-background">
        {/* 12px de respiro entre o conteúdo e a borda do fundo; o
            box-decoration-break (index.css) repete o padding em cada página. */}
        <div className="readout-print-body flex flex-col gap-10 p-3">{children}</div>
      </div>
    );
  }
  if (fluxo) {
    return (
      <div className="deliverable-readout bg-background">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 p-6 pb-12 sm:p-8">{children}</div>
      </div>
    );
  }
  return (
    <div className="deliverable-readout h-full min-h-0 bg-background">
      <ScrollArea className="h-full min-h-0">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 p-6 pb-12 sm:p-8">{children}</div>
      </ScrollArea>
    </div>
  );
}

export function ReadoutHeader({
  kicker,
  title,
  titleDisplay = false,
  lead,
  leadNote,
  leadItalic = false,
  meta,
  children,
}: {
  /** Rótulo acima do título (ex.: "Grupo focal sintético"). Omitido → assume o
   *  NOME DO SQUAD de `meta`: é ele quem assina o documento, e como rótulo ele
   *  responde "quem produziu isto" antes do leitor chegar no tema. */
  kicker?: string;
  title: string;
  /** Título em corpo display (manchete editorial) em vez do h3 padrão. */
  titleDisplay?: boolean;
  /** Frase em destaque (reenquadre/contexto) na barra lateral. */
  lead?: string;
  /** Linha menor abaixo do lead (ex.: pergunta original). */
  leadNote?: string;
  leadItalic?: boolean;
  meta: ReadoutMeta;
  /** Conteúdo extra do cabeçalho (ex.: chips de papéis do debate). */
  children?: ReactNode;
}) {
  const date = text(meta?.date);
  // Sem kicker explícito, o nome do squad ocupa o rótulo. A MetaLine abaixo
  // deixa de repeti-lo sozinha (`showSquad`), então a assinatura sobe para
  // cima do título e a linha de baixo fica só com os experts.
  // `meta.squad` já chega com o nome de exibição: quem traduz slug → nome do catálogo
  // é o CanvasView (`withSquadDisplayName`), uma vez, antes de o entregável descer.
  const kickerText = kicker ?? text(meta?.squad);
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          {/* Neutro e sem ícone: o rótulo diz QUEM assina, não é chamada. Cor
              primária e sparkles competiam com o título logo abaixo, que é o
              que a página tem de mais importante. Vai pelo `Eyebrow`, que já é
              o rótulo de categoria do readout. Um nível acima do eyebrow padrão
              (12px): sem cor nem ícone, o tamanho é o que sustenta a assinatura
              — só aqui, os outros `Eyebrow` seguem em 11px. */}
          {kickerText && <Eyebrow className="text-xs">{kickerText}</Eyebrow>}
          {/* O título para em duas linhas, com reticências, e a frase inteira fica
              no tooltip. Há squad que grava a tese inteira como `titulo` (a
              Simulação de Impactos chegou a 7 linhas em 2000px) e empurrava o
              documento para baixo da dobra. */}
          {titleDisplay ? (
            <h1
              title={title}
              className="line-clamp-2 text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-3xl"
            >
              {title}
            </h1>
          ) : (
            <Heading variant="h3" as="h1" title={title} className="line-clamp-2">
              {title}
            </Heading>
          )}
        </div>
        {date && (
          <p className="shrink-0 pt-1 text-xs font-medium text-muted-foreground">{date}</p>
        )}
      </div>
      {lead && (
        <div className="border-l-2 border-primary/40 pl-3">
          <p
            className={cn(
              "text-sm leading-relaxed",
              leadItalic ? "italic text-foreground/80" : "font-medium text-foreground/90",
            )}
          >
            <TextoComFontes>{lead}</TextoComFontes>
          </p>
          {leadNote && <p className="mt-0.5 text-xs text-muted-foreground">{leadNote}</p>}
        </div>
      )}
      {children}
      <MetaLine meta={meta} kicker={kickerText} />
    </header>
  );
}

function MetaLine({ meta, kicker }: { meta: ReadoutMeta; kicker?: string }) {
  const members = list(meta?.members).filter((m) => has(m.name));
  const squad = text(meta?.squad);
  // Nome do squad igual ao kicker logo acima = repetição; a linha fica só com a
  // contagem de experts.
  const showSquad = !!squad && squad !== kicker;
  if (members.length === 0 && !showSquad) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {members.length > 0 && (
        <div className="flex -space-x-1.5">
          {members.map((m) => (
            <Avatar key={`${m.name}-${m.lens}`} name={m.name} ring />
          ))}
        </div>
      )}
      <span>
        {showSquad && <span className="text-foreground/80">{squad}</span>}
        {members.length > 0 && `${showSquad ? " · " : ""}${plural(members.length, "expert", "experts")}`}
      </span>
    </div>
  );
}

/* O aviso de painel degradado NÃO mora mais aqui: era metadado da execução
   dentro do documento, e ia junto no PDF/markdown exportado. Virou um alerta
   dispensável na tela, em SquadSessionCanvas. */

/** Eyebrow / rótulo de categoria — sentence case, ícone opcional. Padroniza o
    "kicker" dos blocos de destaque (conceito recomendado, hipótese, etc.). */
export function Eyebrow({
  icon: Icon,
  children,
  className,
}: {
  icon?: ComponentType<{ className?: string }>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground", className)}>
      {Icon && <Icon className="size-3.5 shrink-0" />}
      {children}
    </p>
  );
}

/** Rótulo com ícone + o corpo que pertence a ele, como UMA peça.
 *
 * O ícone é um MARCADOR: ele ocupa a coluna da esquerda e o texto — rótulo e
 * corpo — corre na coluna ao lado. O recuo do corpo é `pl-5` = ícone size-3.5
 * (14) + gap-1.5 (6), a mesma aritmética do `INDENT` do ExpandableCard, só que
 * na escala menor de rótulo.
 *
 * Por que existe: o `Eyebrow` acima é dono só do RÓTULO, então cada call site
 * precisava lembrar de recuar o corpo por fora — e seis blocos escritos à mão
 * divergiram (o corpo encostava na borda e passava por baixo do ícone). Com o
 * recuo aqui dentro, o alinhamento não tem como ser esquecido. Todo bloco
 * "rótulo + conteúdo" dos entregáveis deve passar por aqui.
 *
 * `className` carrega o cromo do card (borda, fundo, padding) quando houver;
 * `bodyClass` controla o espaçamento interno do corpo (o conteúdo varia: lista,
 * parágrafos, tabela).
 *
 * `layout`:
 *   stacked (padrão) — rótulo em cima, corpo recuado por baixo dele.
 *   side             — rótulo numa COLUNA estreita à esquerda, régua vertical e
 *                      corpo à direita. Para um campo curto e nomeado dentro de
 *                      um card que já tem texto corrido (ex.: o próximo passo do
 *                      conceito): a coluna nomeia o campo sem gastar uma linha
 *                      inteira, e a régua marca onde o texto começa. `items-
 *                      baseline` casa a 1ª linha do rótulo com a 1ª do corpo —
 *                      os dois têm corpos de texto diferentes, e sem isso o
 *                      rótulo flutuaria acima da linha. */
export function LabeledBlock({
  icon: Icon,
  label,
  labelClass,
  iconClass,
  children,
  className,
  bodyClass,
  layout = "stacked",
}: {
  icon?: ComponentType<{ className?: string }>;
  label: string;
  labelClass?: string;
  iconClass?: string;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
  layout?: "stacked" | "side";
}) {
  if (layout === "side") {
    return (
      <div className={cn("flex items-baseline gap-3 rounded-md bg-muted/40 p-3", className)}>
        {/* Neutro: o rótulo NOMEIA o campo, não o destaca. Em primária ele
            disputava com o texto que ele mesmo apresenta — e a régua vertical
            já basta para separar as duas colunas. */}
        <p
          className={cn(
            "w-14 shrink-0 text-[11px] font-semibold leading-tight",
            labelClass ?? "text-muted-foreground",
          )}
        >
          {Icon && <Icon className={cn("mr-1 inline size-3.5 shrink-0", iconClass)} />}
          {label}
        </p>
        <div
          className={cn(
            "border-l border-border/60 pl-3 text-sm leading-relaxed text-foreground/90",
            bodyClass,
          )}
        >
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <p className={cn("flex items-center gap-1.5 text-xs font-semibold", labelClass ?? "text-foreground")}>
        {Icon && <Icon className={cn("size-3.5 shrink-0", iconClass)} />}
        {label}
      </p>
      <div className={cn("pl-5", bodyClass)}>{children}</div>
    </div>
  );
}

/** Par "termo → definição" numa linha corrida: o TERMO em destaque abrindo a
 * linha, a definição em texto secundário logo depois.
 *
 * É o padrão mais repetido dos entregáveis ("Responsável: …", "Regulatório: …",
 * "Por que: …", e o nome do conceito abrindo os itens de avançar/descartar). O
 * termo é a âncora de varredura: quem lê a coluna passa os olhos pelos termos e
 * só desce na definição que interessa. Por isso ele é `font-semibold` +
 * `text-foreground` cheio, contra o `text-muted-foreground` da definição — o
 * contraste é o que faz a varredura funcionar.
 *
 * `font-semibold` e não `font-bold`: no vocabulário deste código o 700 é dos
 * numerais de ranking (o único display numérico); 600 é o bold de texto, e é o
 * que o resto dos entregáveis já usa em títulos e rótulos.
 *
 * Antes disso cada call site escrevia o par à mão e os pesos/cores divergiram
 * (`text-foreground/80`, `/90`, `muted-foreground`, todos em `font-medium`, que
 * quase não se distinguia do corpo). Todo par termo→definição dos entregáveis
 * deve passar por aqui.
 *
 * `as` escolhe a tag (item de lista é `li`); `separator` é ":" (definição) ou
 * "—" (complemento). Sem definição, o termo fecha a linha sozinho, sem
 * pontuação órfã. */
export function TermPair({
  term,
  children,
  as: As = "p",
  separator = ":",
  className,
  termClass,
}: {
  term: ReactNode;
  children?: ReactNode;
  as?: "p" | "li" | "div" | "span";
  separator?: string;
  className?: string;
  termClass?: string;
}) {
  const hasDef = children != null && children !== false && children !== "";
  // Termo opcional (ex.: o "quem" da ideação nem sempre vem): sem ele a linha é
  // só a definição — nunca um ":" órfão abrindo o parágrafo.
  const hasTerm = term != null && term !== false && term !== "";
  const colon = hasTerm && hasDef && separator === ":";
  // O ":" cola no termo (é pontuação dele); qualquer outro separador respira dos
  // dois lados. Sem termo OU sem definição não há o que separar.
  let junta = "";
  if (hasTerm && hasDef) junta = colon ? " " : ` ${separator} `;
  return (
    <As className={cn("text-sm leading-relaxed text-muted-foreground", className)}>
      {hasTerm && (
        <span className={cn("font-semibold text-foreground", termClass)}>
          {term}
          {colon ? ":" : ""}
        </span>
      )}
      {junta}
      {hasDef ? children : null}
    </As>
  );
}

/* ── Escala alto / médio / baixo ────────────────────────────────────────────
   Duas receitas classificam nessa escala — o comitê pontua o NÍVEL DE RISCO de
   uma oportunidade, a simulação pontua SEVERIDADE e PROBABILIDADE de um
   impacto — e as duas recebem o valor do motor sem forma fixa: "medio",
   "Médio", "MÉDIA", "  alta  ".

   O que se compartilha é a normalização e a cor; o RÓTULO fica com quem chama,
   porque o gênero muda com o substantivo ("risco alto" × "severidade alta") e
   um rótulo compartilhado sairia errado numa das duas. */
export type LevelKey = "alto" | "medio" | "baixo";

/* Masculino e feminino explícitos, em vez de cortar a vogal final: cortar
   acertaria "alta"→"alt" e erraria qualquer valor fora do enum, e a tabela
   deixa visível exatamente o que o motor pode mandar. */
const LEVELS: Record<string, LevelKey> = {
  alto: "alto",
  alta: "alto",
  medio: "medio",
  media: "medio",
  baixo: "baixo",
  baixa: "baixo",
};

/** Chave normalizada, ou `null` quando o valor não é da escala (o render
 *  mostra o valor cru em vez de inventar um nível).
 *
 *  O range de combinantes vai ESCAPADO. Escritos literais, esses caracteres são
 *  invisíveis no fonte e qualquer normalização de arquivo os apaga sem deixar
 *  rastro: a classe vira vazia, "médio" para de casar e o nível cai calado. */
export function levelKey(value: unknown): LevelKey | null {
  if (typeof value !== "string") return null;
  const k = value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return LEVELS[k] ?? null;
}

/** Cor do nível — o mesmo token do badge que o carrega, para a tinta nunca
 *  contradizer o rótulo. */
export const LEVEL_VARIANT: Record<LevelKey, "error" | "warning" | "success"> = {
  alto: "error",
  medio: "warning",
  baixo: "success",
};

/** Tag "rótulo: valor" — o dado secundário que acompanha um card sem virar
 * linha de texto (maturidade, sizing, impacto, esforço, as notas por lente).
 *
 * É o `TermPair` em caixa: mesma leitura (rótulo apagado, valor cheio), mesma
 * pontuação (o ":" fecha o rótulo), só que numa linha de tags varríveis em vez
 * de um parágrafo. Radius pequeno e fundo `muted` — a PÍLULA (ver `Pill`) é
 * outra coisa: ela carrega entidade (pessoa, critério), esta carrega medida.
 *
 * `tabular-nums` sempre: a maioria dos valores é número, e dígito de largura
 * fixa mantém a fileira de chips estável quando a nota muda entre disparos.
 *
 * Existe porque os cinco call sites do comitê divergiram em DUAS medidas de
 * padding (px-2/py-0.5 contra px-2.5/py-1) na mesma tela e às vezes no mesmo
 * card, e um deles tinha perdido o ":" pelo caminho. */
export function MetricChip({
  label,
  children,
  tint,
}: {
  label: string;
  children: ReactNode;
  /** Fundo do chip quando a MEDIDA tem magnitude a comunicar (as notas por
   *  lente usam o heat da matriz — ver `heatBg`). Substitui o `muted` neutro;
   *  omitido, o chip é o de sempre. O texto NÃO muda de cor: o heat vai só até
   *  36% de opacidade justamente para o token de texto seguir legível. */
  tint?: string;
}) {
  return (
    <span
      className={cn(
        "rounded border border-border/60 px-2.5 py-1 text-xs tabular-nums text-foreground/90",
        !tint && "bg-muted/40",
      )}
      style={tint ? { background: tint } : undefined}
    >
      <span className="text-muted-foreground">{label}:</span> {children}
    </span>
  );
}

/** Pílula de entidade — quem/o quê, normalmente com avatar ou código na frente
 * (experts na sessão, critérios de priorização, papéis do debate).
 *
 * `rounded-full` + fundo de card contra o `rounded` + `muted` do `MetricChip`:
 * a forma é o que separa "isto é alguém/algo" de "isto é uma medida". Estava
 * copiada em seis arquivos com a string de classe idêntica. */
export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 rounded-full border border-border/60 bg-card px-2.5 py-1 text-xs text-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ── A escala de respiro do entregável ──────────────────────────────────────
   São DOIS níveis, e a distinção é o que faz a página se ler:
     assunto  — blocos com título próprio (o veredito × os riscos);
     parte    — pedaços do mesmo assunto (o veredito, a primeira ação e o plano
                que a executa são uma coisa só).
   Com um nível só, ou tudo cola ou tudo se descola e o leitor perde o
   agrupamento. Como constante — a mesma medida em toda aba de todo entregável,
   sem string repetida por painel. Mudar a régua é mudar AQUI.

   Na TELA a régua é generosa (dobrada em 2026-08-07: no valor antigo — mt-8 /
   gap-12 — a primeira seção colava na barra de abas e os assuntos corriam
   juntos). No PAPEL não: a aba vira capítulo em A4 (ver o modo print de
   `ReadoutTabs`), 96px entre assuntos comem um décimo de página cada e o
   `mt` da barra vira um buraco embaixo do título do capítulo — numa tela isso é
   respiro, numa folha é página desperdiçada. Por isso os valores de print são
   próprios e vivem AQUI, ao lado dos de tela, e não num @media print distante
   que ninguém lembra de mexer junto. */
/* O `pb-[120px]` é só da TELA, e é rodapé, não respiro entre assuntos: sem ele
   o último bloco de cada aba encosta na base do ScrollArea e fica sem zona de
   descanso — o scatter da aba Mapa era o caso visível. No papel não entra: a
   aba vira capítulo com quebra de página, e 120px no fim de cada capítulo é
   exatamente a página desperdiçada que a régua acima existe para evitar. */
const READOUT_TAB_PANEL = "mt-16 flex flex-col gap-24 pb-[120px]";
const READOUT_TAB_PANEL_PRINT = "mt-6 flex flex-col gap-10";

const READOUT_SECTION_GROUP = "flex flex-col gap-12";
/* No papel o grupo é BLOCO (space-y), não flex: o Chrome, ao empurrar para a
   página seguinte um filho com `break-inside: avoid` (os `article` da
   deliberação por especialista) dentro de um flex column, não desloca o que vem
   depois — o último card saía SOBREPOSTO ao capítulo seguinte no PDF. Bloco
   fragmenta certo; space-y-6 dá o mesmo respiro do gap-6. */
const READOUT_SECTION_GROUP_PRINT = "space-y-6";

/** Agrupa subseções que são o MESMO assunto dentro de um `ReadoutTabPanel`,
 *  com o respiro menor. Sem isso todo filho do painel recebe a distância de
 *  assunto e o agrupamento some. */
export function ReadoutSectionGroup({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const print = useReadoutPrint();
  return (
    <div className={cn(print ? READOUT_SECTION_GROUP_PRINT : READOUT_SECTION_GROUP, className)}>
      {children}
    </div>
  );
}

/** Painel de uma aba do entregável, com o respiro padrão já embutido. Use no
 *  lugar de `TabsContent` cru: assim o espaçamento entre abas e entre subseções
 *  é o mesmo em todo entregável e não depende de cada painel repetir a classe.
 *  `className` só soma (ex.: `md:flex-row` num painel de duas colunas). */
export function ReadoutTabPanel({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  const print = useReadoutPrint();
  return (
    <TabsContent
      value={value}
      className={cn(print ? READOUT_TAB_PANEL_PRINT : READOUT_TAB_PANEL, className)}
    >
      {children}
    </TabsContent>
  );
}

/** Bandas de coluna para tabelas largas: alterna DOIS tons de opacidade do
 * mesmo fundo (`bg-muted` a 40% e a 20%), para o olho não perder a coluna ao
 * atravessar uma linha comprida. Substitui filete vertical — a banda separa sem
 * desenhar mais uma grade em cima do texto.
 *
 * Dois tons, e não tom/transparente: toda coluna fica dentro de uma faixa, então
 * a última não parece sobra de fora da tabela. O contraste entre 40% e 20% é o
 * suficiente para marcar a virada e baixo o bastante para o texto continuar
 * sendo o que se lê.
 *
 * Vai como `<colgroup>` (primeiro filho de `<table>`): o fundo é da COLUNA, não
 * de cada célula, então cabeçalho e corpo ficam alinhados sozinhos e a tabela
 * pode ganhar ou perder linhas sem ninguém repintar nada.
 *
 * Só vale para tabela de TEXTO. Onde a célula já tem fundo próprio carregando
 * dado — heatmap da matriz de priorização, chips de posição do conselho — a
 * banda disputa com o dado e não deve ser usada. */
export function ColumnBands({ count }: { count: number }) {
  return (
    <colgroup>
      {Array.from({ length: count }, (_, i) => (
        <col key={i} className={i % 2 === 0 ? "bg-muted/40" : "bg-muted/20"} />
      ))}
    </colgroup>
  );
}

/** Cabeçalho de seção padronizado: ícone (lucide) + título em sentence case. */
export function SectionHeader({
  icon: Icon,
  title,
  iconClass,
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  iconClass?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      {Icon && <Icon className={cn("size-4 shrink-0 text-muted-foreground", iconClass)} />}
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
    </div>
  );
}

/** Bloco-destaque da recomendação/veredito da sessão. `flat` (default nas abas
    de Recomendação) = sem card: o fundo da própria aba é a superfície e os
    grupos se separam por espaçamento; com card fica reservado a usos
    secundários (ex.: hipótese central no plano). */
export function RecommendationCard({
  kicker = "Conceito recomendado",
  icon = Award,
  title,
  description,
  rationale,
  rationaleLabel = "Por que venceu",
  firstAction,
  flat = false,
}: {
  kicker?: string;
  icon?: ComponentType<{ className?: string }>;
  title?: string;
  description?: string;
  rationale?: string;
  rationaleLabel?: string;
  firstAction?: string;
  flat?: boolean;
}) {
  const body = (
    <>
      <Eyebrow icon={icon}>{kicker}</Eyebrow>
      <div className="flex flex-col gap-1.5">
        {title && (
          <h3 className={cn("font-semibold text-foreground", flat ? "text-xl sm:text-2xl leading-snug" : "text-lg")}>
            {title}
          </h3>
        )}
        {description && (
          <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {rationale && (
        <p className="border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">{rationaleLabel}:</span> {rationale}
        </p>
      )}
      {firstAction && (
        <p className="border-t border-border pt-3 text-sm leading-relaxed text-foreground/90">
          <span className="font-semibold">Primeira ação:</span> {firstAction}
        </p>
      )}
    </>
  );
  if (flat) return <section className="flex flex-col gap-4">{body}</section>;
  return <Card className="flex flex-col gap-4 rounded-xl border border-border bg-popover p-6">{body}</Card>;
}

/** Seção de conteúdo. `flat` (2º nível) = sem card, só ícone + título + corpo;
    senão um Card sólido (1º nível). O ícone (lucide) agora é renderizado. */
export function Section({
  icon,
  title,
  iconClass,
  children,
  flat = false,
  compact = false,
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  iconClass?: string;
  children: ReactNode;
  flat?: boolean;
  compact?: boolean;
}) {
  // Com ícone no título, o corpo alinha pela ESQUERDA DO TÍTULO (não do ícone):
  // pl-6 = ícone (size-4, 16px) + gap-2 (8px).
  const body = <div className={cn(icon && "pl-6")}>{children}</div>;
  if (flat) {
    return (
      <section className="flex flex-col gap-2.5">
        <SectionHeader icon={icon} title={title} iconClass={iconClass} />
        {body}
      </section>
    );
  }
  return (
    <Card className={cn("flex flex-col gap-3 rounded-xl border-border/60", compact ? "p-5" : "p-6")}>
      <SectionHeader icon={icon} title={title} iconClass={iconClass} />
      {body}
    </Card>
  );
}

/** Grade flat de insights (2 colunas no desktop). Distribui os blocos de 2º nível
    do veredito (concorda / diverge / pontos cegos / critérios) sem virar 4 cards. */
export function InsightGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-x-10 gap-y-7 sm:grid-cols-2">{children}</div>;
}

/** Contêiner leve — borda + fundo transparente (vs o Card branco sólido). Para
    blocos que merecem moldura mas não destaque (ranking, matriz, scatter). */
export function Panel({
  icon,
  title,
  iconClass,
  children,
  className,
}: {
  icon?: ComponentType<{ className?: string }>;
  title?: string;
  iconClass?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-4 rounded-xl border border-border/60 p-5", className)}>
      {(icon || title) && <SectionHeader icon={icon} title={title ?? ""} iconClass={iconClass} />}
      {/* Com ícone, o corpo alinha pela esquerda do título (pl-6 = ícone + gap). */}
      <div className={cn(icon && "pl-6")}>{children}</div>
    </div>
  );
}

export function Field({
  icon: Icon,
  label,
  children,
}: {
  icon?: ComponentType<{ className?: string }>;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        {Icon && <Icon className="size-3.5 shrink-0" />}
        {label}
      </p>
      <div className="text-sm leading-relaxed text-foreground/90">{children}</div>
    </div>
  );
}

/** Prosa do entregável — render markdown (os campos do LLM trazem negrito/listas);
    degrada para parágrafo simples quando é texto puro. */
/* Prosa e itens aceitam o texto AINDA COM as tags `[fonte: …]`/`[premissa: …]`
   e fazem a limpeza aqui, no lugar onde os chips nascem — é o que põe a
   procedência ao lado da frase em vez de numa lista no fim do documento. Quem
   passa texto já limpo (a maior parte do entregável, que vem do `deepCleanRefs`
   da raiz) não muda de comportamento: sem tag, nada renderiza.
   No modo print os chips não existem (popover não sobrevive ao papel), então a
   premissa volta à forma inline "(premissa: X)" do `cleanRefs`. A fonte
   impressa continua vindo da macro `sources` do template do motor. */

/** Um trecho de texto com a procedência ao lado: a prosa limpa e, colados nela,
    o chip das fontes que ela cita e o das premissas que ela assume. É a peça
    inline — serve dentro de `<p>`, de um `TermPair` ou de um item; quem precisa
    de markdown usa `Prose`. */
export function TextoComFontes({ children }: { children?: unknown }) {
  const print = useReadoutPrint();
  if (typeof children !== "string" || !children.trim()) return null;
  return (
    <>
      {cleanRefs(children, print ? "parentese" : "chip")}
      <SourceChips refs={refsDoTexto(children)} />
      <PremissaChip premissas={premissasDoTexto(children)} />
    </>
  );
}

export function Prose({ children }: { children?: string }) {
  const print = useReadoutPrint();
  if (!children) return null;
  const refs = refsDoTexto(children);
  const premissas = premissasDoTexto(children);
  const texto = cleanRefs(children, print ? "parentese" : "chip");
  if (refs.length === 0 && premissas.length === 0)
    return <ChatMarkdown content={texto} className="text-muted-foreground" />;
  /* O último parágrafo vira inline para os chips fluírem DEPOIS da última
     palavra, e não numa linha só deles — que é o que um irmão de <p> faria. */
  return (
    <div className="[&>*:last-child]:inline">
      <ChatMarkdown content={texto} className="text-muted-foreground" />
      <SourceChips refs={refs} />
      <PremissaChip premissas={premissas} />
    </div>
  );
}

export function BulletList({ items }: { items: string[] }) {
  const print = useReadoutPrint();
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item, i) => (
        <li key={`${i}-${item}`} className="flex gap-2 text-sm text-muted-foreground">
          <span className="flex h-[1.625em] shrink-0 items-center">
            <span className="size-1 rounded-full bg-primary/50" />
          </span>
          <span className="leading-relaxed">
            {cleanRefs(item, print ? "parentese" : "chip")}
            <SourceChips refs={refsDoTexto(item)} />
            <PremissaChip premissas={premissasDoTexto(item)} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Avatar do membro: usa a ilustração oficial do catálogo quando o nome casa
    com um agente conhecido; senão cai nas iniciais sobre o tom da paleta. */
export function Avatar({
  name,
  size = "md",
  ring = false,
}: {
  name: string;
  size?: "sm" | "md";
  ring?: boolean;
}) {
  const src = avatarSrcByName(name);
  const sizeClass = size === "sm" ? "size-5" : "size-6";
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        title={name}
        loading="lazy"
        className={cn("shrink-0 rounded-full object-cover", sizeClass, ring && "ring-2 ring-background")}
      />
    );
  }
  return (
    <span
      title={name}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-semibold text-primary",
        sizeClass,
        size === "sm" ? "text-[9px]" : "text-[10px]",
        ring && "ring-2 ring-background",
      )}
    >
      {initials(name)}
    </span>
  );
}

export interface ReadoutTab {
  value: string;
  label: string;
  available: boolean;
}

/** Navbar de abas — só renderiza as que têm conteúdo; vazio total → estado vazio.
    Os filhos são os TabsContent (sempre presentes; sem trigger não são acessíveis).
    `value`/`onValueChange` (opcionais) ligam o modo controlado — para elementos
    fora da navbar (ex.: selos do hero do comitê) poderem abrir uma aba.
    A navbar é STICKY no scroll do shell: a recomendação (primeira aba) fica a um
    toque de distância em qualquer ponto do documento, sem bloco fixo ocupando a
    dobra. O fundo sólido cobre o conteúdo que passa por baixo. */
/* Ancestral que realmente rola. O readout NÃO rola na janela: ele vive dentro
   do ScrollArea do ReadoutShell, então `window.scrollY` fica sempre 0 e a
   sombra nunca apareceria. Procurar por overflow computado (em vez do atributo
   interno do Radix) mantém isto funcionando se a biblioteca de UI mudar. */
function nearestScroller(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

/** `true` a partir do momento em que a rolagem sai do topo — ou seja, quando a
    barra grudada passou a cobrir conteúdo. Em repouso ela está no fluxo e uma
    sombra ali seria decoração; com conteúdo por baixo, a sombra é o que informa
    que um elemento flutua sobre o outro. */
function useStuck() {
  const ref = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const scroller = nearestScroller(el);
    const target: HTMLElement | Window = scroller ?? window;
    const read = () => setStuck((scroller ? scroller.scrollTop : window.scrollY) > 0);
    read();
    target.addEventListener("scroll", read, { passive: true });
    return () => target.removeEventListener("scroll", read);
  }, []);
  return { ref, stuck };
}

export function ReadoutTabs({
  tabs,
  value,
  onValueChange,
  children,
}: {
  tabs: ReadoutTab[];
  value?: string;
  onValueChange?: (value: string) => void;
  children: ReactNode;
}) {
  const print = useReadoutPrint();
  // Antes de qualquer early return: hook não pode ficar atrás de condicional.
  const { ref: barRef, stuck } = useStuck();
  const avail = tabs.filter((t) => t.available);
  if (avail.length === 0) return <EmptyReadout />;

  /* Modo print (PDF A4): papel não tem abas — cada aba vira um CAPÍTULO em
     sequência, com o rótulo como título de seção e quebra de página entre
     capítulos (via .readout-chapter no CSS de print). Os children (TabsContent)
     são renderizados uma vez POR capítulo dentro de um Tabs raiz fixado no
     value daquele capítulo — só o painel correspondente monta; os consumidores
     não mudam nada. */
  if (print) {
    return (
      <div className="flex flex-col gap-12">
        {avail.map((t) => (
          <section key={t.value} className="readout-chapter flex flex-col">
            <h2 className="border-b border-border pb-2 text-sm font-semibold text-muted-foreground">
              {t.label}
            </h2>
            <Tabs value={t.value} className="w-full">
              {children}
            </Tabs>
          </section>
        ))}
      </div>
    );
  }

  return (
    <Tabs
      value={value}
      defaultValue={avail[0].value}
      onValueChange={onValueChange}
      className="w-full"
    >
      {/* A sombra só entra depois que a rolagem começa (ver `useStuck`): parada
          no topo, a barra está no fluxo e não há nada por baixo para separar.
          Valor explícito, e não `shadow-md`: o entregável é claro sobre claro
          (barra #fff sobre fundo quase branco) e os 10% de preto do token
          sumiam. Sombra só para BAIXO — a barra não flutua, ela cobre.
          O filete da barra é do TabsList (`variant="underline"` = border-b);
          reforçar aqui com mais uma borda duplicaria a linha. */}
      <div
        ref={barRef}
        className={cn(
          "sticky top-0 z-10 -mt-2 bg-background pt-2 transition-shadow duration-200",
          stuck && "shadow-[0_6px_16px_-6px_rgb(0_0_0/0.28)]",
        )}
      >
        <TabsList variant="underline" size="sm" overflow="scroll" className="w-full">
          {avail.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {children}
    </Tabs>
  );
}

export function EmptyReadout() {
  return (
    <Card className="flex flex-col items-center gap-2 rounded-xl border-border/60 p-10 text-center">
      <Sparkles className="size-5 text-muted-foreground" />
      <p className="text-sm font-medium text-foreground">Entregável sem conteúdo estruturado</p>
      <p className="max-w-sm text-xs text-muted-foreground">
        A sessão não produziu campos suficientes para montar o documento. Veja as fases na aba
        Arquivos.
      </p>
    </Card>
  );
}
