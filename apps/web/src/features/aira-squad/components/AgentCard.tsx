import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Crown, ListChecks, ScanSearch, Lightbulb, MessagesSquare, HeartHandshake,
  Combine, Brain, CircleHelp, Target, LayoutTemplate, MousePointerClick,
  FlaskConical, Gauge, UserCheck, ChartColumn,
  // Fornada inovação — ícones temáticos
  Users, Presentation, HandHeart, Eye, Footprints, ShoppingCart, ShieldCheck,
  Handshake, Telescope, Globe, NotebookPen, FolderOpen, Sparkles, Compass,
  Megaphone, TriangleAlert, Binoculars, TrendingUp, DollarSign, Rocket,
  /* `Map` entra APELIDADO: o nome cru sombreia o `Map` do JavaScript no módulo
     inteiro, e `new Map()` vira "only a void function can be called with the
     'new' keyword" — um erro que não aponta para o import que o causou. */
  Briefcase, Map as MapIcon, Network, Workflow, Zap, RotateCcw, CircleCheck, Wrench,
  Split, Link, Store, TrendingDown, Cpu, Route, Scale, Factory,
  Archive, Camera, Check, Maximize2, Pencil, Plus, Trash2, X,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Heading } from "@aira/ui/components/heading";
import { IconButton } from "@aira/ui/components/icon-button";
import { Textarea } from "@aira/ui/components/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";
import { DETAIL_FRAME } from "../lib/catalog-card";
import { expertAvatarSrc, expertBodySrc } from "../lib/expert-avatar";
import { isNotProvided } from "../lib/not-provided";
import { personaAvatarSrc, type PersonaMember } from "../lib/persona-profile";
import type { AgentPerspective } from "../studio/lib/agent-persona";
import { Astroid } from "@/components/icons/astroid";
import { UsedByMenu } from "@/components/shared/UsedByMenu";
import { AgentBadge, AgentKindChoice } from "./AgentBadge";
import { AvatarLibraryDialog } from "./AvatarLibraryDialog";
import { OrchestratorFace } from "./OrchestratorPreview";
import {
  PickMethodDialog,
  type AgentMethodOption,
  type EstadoDoCatalogo,
} from "./PickMethodDialog";
import type {
  AgentKind, Expert, ExpertScope, ExpertSkill, ExpertTone,
  ExpertValidationState, SkillIconKey,
} from "../types";

/** O que a ficha devolve quando a pessoa salva: só o que o CORPUS modela.
    O arquétipo saiu da ficha em 15/09 (ver `AgentBadge`); a CLASSE voltou em
    16/09, e é ela que decide a aba em que o agente aparece. */
export interface AgentDraft {
  name: string;
  description: string;
  /** A classe das abas: Especialista ou Stakeholder (`AgentKindChoice`). */
  kind: AgentKind;
  /** A ilustração, da biblioteca de avatares prontos (16/09). Ausente quando o
      agente não tem ilustração e ninguém escolheu uma (cai no DiceBear). */
  avatarUrl?: string;
  /** Métodos do repertório, por slug, na ordem em que a ficha os mostra. */
  methodSlugs: string[];
  /** Ponto de vista e raciocínio (`AgentPerspective`). Ausente quando a ficha
      não conhece a prosa do agente, e aí quem salva não mexe nela. */
  perspective?: AgentPerspective;
}

/** O rótulo de uma seção da ficha, abaixo da linha que a separa da anterior. */
const ROTULO_DE_SECAO = "text-tiny font-medium tracking-wide text-muted-foreground";

/* ── Os três atributos que o §6.9 exige em toda superfície onde a peça apareça:
   de onde vem, quanto se pode confiar nela, e quando mudou. Sem eles "um item
   nunca usado e um item que sustentou quarenta sessões parecem a mesma coisa
   numa lista". ── */

const SCOPE_LABEL: Record<ExpertScope, string> = {
  library: "Biblioteca padrão",
  shared: "Compartilhado",
  own: "Próprio",
};

const VALIDATION_LABEL: Record<ExpertValidationState, string> = {
  draft: "Rascunho",
  rehearsed: "Ensaiado",
  "in-use": "Em uso",
  curated: "Curado",
};

/* Mesma leitura de variante do badge de situação do `SquadCard`: warning é
   atenção real (nunca rodou), success é confirmação real (passou pela
   curadoria). Os dois degraus do meio são neutros de propósito — subir um
   degrau não é uma conquista a comemorar em cor. */
const VALIDATION_VARIANT: Record<
  ExpertValidationState,
  "default" | "secondary" | "success" | "warning"
> = {
  draft: "warning",
  rehearsed: "secondary",
  "in-use": "default",
  curated: "success",
};

/** "Atualizado há 3 dias". Relativo enquanto a distância ainda diz algo; a
    partir de um mês a data é mais informativa que a contagem. */
function atualizadoEm(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const dias = Math.floor((Date.now() - t) / 86_400_000);
  if (dias <= 0) return "Atualizado hoje";
  if (dias === 1) return "Atualizado ontem";
  if (dias < 30) return `Atualizado há ${dias} dias`;
  return `Atualizado em ${new Date(t).toLocaleDateString("pt-BR")}`;
}

/* Tons do círculo de fundo do avatar — Record em escopo de módulo
   (mesmo padrão do TONE_CLASSES do Badge do DS). */
const TONE_BG: Record<ExpertTone, string> = {
  blue: "bg-blue-100 dark:bg-blue-950/60",
  violet: "bg-violet-100 dark:bg-violet-950/60",
  teal: "bg-teal-100 dark:bg-teal-950/60",
  amber: "bg-amber-100 dark:bg-amber-950/60",
  indigo: "bg-indigo-100 dark:bg-indigo-950/60",
  rose: "bg-rose-100 dark:bg-rose-950/60",
};

/** A casca do card compacto da grade de Agentes, a mesma para o agente do
    catálogo e para a persona: as duas variantes dividem a grade em "Todos". */
const GRID_CARD =
  "group relative flex h-full flex-col items-start gap-0 rounded-lg border-border bg-card p-4";

/** O hover e o cursor só onde o card abre alguma coisa: na mesa da ficha do
    Squad Studio ele é só leitura (usuário, 23/09), e acender ali prometia um
    clique que não existe. */
const GRID_CARD_CLICAVEL =
  "cursor-pointer transition-all duration-300 hover:border-primary/50 hover:bg-accent/10";

export const SKILL_ICONS: Record<SkillIconKey, LucideIcon> = {
  // ── Catálogo de design (originais) ──
  checklist: ListChecks,
  critique: ScanSearch,
  ideation: Lightbulb,
  interview: MessagesSquare,
  empathy: HeartHandshake,
  synthesis: Combine,
  brainstorm: Brain,
  hmw: CircleHelp,
  priority: Target,
  wireframe: LayoutTemplate,
  prototype: MousePointerClick,
  concept: FlaskConical,
  metrics: Gauge,
  usability: UserCheck,
  analysis: ChartColumn,
  // ── Fornada inovação (temáticos) ──
  facilitation: Users,
  session: Presentation,
  climate: HandHeart,
  observation: Eye,
  behavior: Footprints,
  purchase: ShoppingCart,
  expertise: FlaskConical,
  validation: ShieldCheck,
  application: Lightbulb,
  alignment: Target,
  stakeholders: Handshake,
  scenarios: Telescope,
  context: Globe,
  capture: NotebookPen,
  organize: FolderOpen,
  lateral: Sparkles,
  question: CircleHelp,
  vision: Compass,
  scoring: ChartColumn,
  leadership: Megaphone,
  risk: TriangleAlert,
  competitive: Binoculars,
  market: TrendingUp,
  finance: DollarSign,
  commercial: Handshake,
  initiative: Rocket,
  portfolio: Briefcase,
  discovery: MapIcon,
  systems: Network,
  patterns: Workflow,
  provocation: Zap,
  reframe: RotateCcw,
  feasibility: CircleCheck,
  implementation: Wrench,
  convergence: Split,
  interdependence: Link,
  retail: Store,
  pressure: TrendingDown,
  tech: Cpu,
  roadmap: Route,
  compliance: Scale,
  production: Factory,
  optimization: Gauge,
};

interface AgentCardProps {
  expert: Expert;
  /** grid (default): card compacto no padrão PersonaCard; detail: perfil completo. */
  variant?: "grid" | "detail";
  /** Título hierárquico do expert no time (ex.: "Research lead") — coroa no
      canto do card compacto com o título no tooltip. */
  leadTitle?: string;
  /** Restringe as habilidades exibidas (ex.: as habilitadas no time).
      Omitido, mostra o catálogo completo do expert. */
  skillIds?: string[];
  onSkillClick?: (skill: ExpertSkill) => void;
  /** Presente = a imagem do perfil vira alvo de troca (hover + câmera). Ausente
      = imagem só de leitura. Onde a ficha autora, o alvo só acende no modo
      edição — a troca é um campo como os outros. */
  onChangeImage?: (file: File) => void;
  /** Presente = a ficha (variante `detail`) ganha o botão "Editar" e, com ele
      ligado, todo campo que o corpus modela vira entrada. "Salvar" entrega o
      rascunho INTEIRO de uma vez. Ausente = consulta — é o que separa o compor,
      onde se autora, da biblioteca, onde se lê. Ignorada na variante `grid`.

      Devolver `false` RECUSA a gravação: a ficha continua em edição, com o
      rascunho na tela. Até 21/09 o retorno era ignorado, e um chamador que
      desistia de gravar (agente sem card no corpus) via a ficha fechar e a
      tela voltar como se tivesse salvo — a edição sumia sem sintoma. */
  onSaveAgent?: (rascunho: AgentDraft) => boolean | void | Promise<boolean | void>;
  /** Confirmação antes de DESCARTAR um rascunho com alterações. Ausente = o
      Cancelar descarta direto, que é o que a biblioteca (só leitura) e os
      testes montam. Quem edita passa a sua — o `useConfirm` mora no chamador,
      porque ele exige o `ConfirmProvider` na árvore. */
  confirmarDescarte?: () => Promise<boolean>;
  /** Arquiva o agente (ícone com tooltip, 15/10). Ausente = a ficha não oferece o
      gesto, que é o caso da biblioteca. O diálogo de recusa por uso fica com quem
      passa a prop, pelo mesmo motivo do `confirmarDescarte`: o `useConfirm` exige o
      `ConfirmProvider`, e os testes montam a ficha sem ele. */
  onArchive?: () => void;
  /** Exclui o agente de vez (ícone com tooltip, 15/10). A confirmação é de quem passa. */
  onDelete?: () => void;
  /** Abre o editor completo do agente (lente em prosa e tensões), que a ficha não edita.
      Ausente = a ficha não oferece o caminho. */
  onOpenEditor?: () => void;
  /** As ações da ficha que NÃO autora: a do agente arquivado leva Restaurar e Excluir
      (15/10). Ignorada quando há `onSaveAgent`. */
  acoesDeLeitura?: ReactNode;
  /** O checkbox no canto do card da grade (15/10), ao lado do crachá, para agir sobre
      vários de uma vez. Marcar não abre a ficha. */
  selecao?: { marcado: boolean; onChange: (marcado: boolean) => void };
  /** Métodos cadastrados na biblioteca: o que o seletor do repertório oferece.
      Vazio = o modo edição não tem de onde escolher, e o seletor diz isso — cadastrar
      é gesto da aba Métodos (D-3), não daqui. */
  methodCatalog?: readonly AgentMethodOption[];
  /** Carregando / erro do catálogo. Sem ele, o seletor não distingue "a lista não veio"
      de "não há o que oferecer". */
  methodCatalogStatus?: EstadoDoCatalogo;
  /** A ficha (`detail`) abre já em edição — ver `AgentDetailCard`. */
  editarAoAbrir?: boolean;
  /** A edição terminou (Salvar = `true`, Cancelar = `false`). */
  onEditingEnd?: (salvou: boolean) => void;
  /** Os squads em que o agente senta (variante `detail`): o "Usado por" da
      ficha, no padrão de "Agentes que usam este dossiê". Ausente = a ficha
      não diz; vazio = diz que nenhum. */
  usedBy?: readonly string[];
  /** Os `avatarUrl` que algum agente da lista usa: o recorte "Em uso" da
      biblioteca de avatares (16/09). */
  avatarsInUse?: ReadonlySet<string>;
  /** Ponto de vista e raciocínio do agente, tirados da prosa do card
      (variante `detail`, 15/09). Só o compor tem de onde tirar (a loja): a
      API da biblioteca não serve a prosa, que é o prompt do agente. Ausente =
      as duas seções não aparecem, nem em edição. */
  perspective?: AgentPerspective;
  onClick?: () => void;
  className?: string;
}

export function AgentCard({
  expert,
  variant = "grid",
  leadTitle,
  skillIds,
  onSkillClick,
  onChangeImage,
  onSaveAgent,
  methodCatalog,
  methodCatalogStatus,
  editarAoAbrir,
  onEditingEnd,
  confirmarDescarte,
  onArchive,
  onDelete,
  onOpenEditor,
  acoesDeLeitura,
  selecao,
  usedBy,
  avatarsInUse,
  perspective,
  onClick,
  className,
}: AgentCardProps) {
  // Ilustração oficial do expert; DiceBear para experts criados pelo usuário.
  const avatarSrc = useMemo(() => expertAvatarSrc(expert), [expert]);
  const skills = skillIds
    ? expert.skills.filter((skill) => skillIds.includes(skill.id))
    : expert.skills;

  if (variant === "detail") {
    return (
      <AgentDetailCard
        expert={expert}
        skills={skills}
        avatarSrc={avatarSrc}
        bodySrc={expertBodySrc(expert)}
        onSkillClick={onSkillClick}
        onChangeImage={onChangeImage}
        onSaveAgent={onSaveAgent}
        methodCatalog={methodCatalog}
        methodCatalogStatus={methodCatalogStatus}
        editarAoAbrir={editarAoAbrir}
        onEditingEnd={onEditingEnd}
        confirmarDescarte={confirmarDescarte}
        onArchive={onArchive}
        onDelete={onDelete}
        onOpenEditor={onOpenEditor}
        acoesDeLeitura={acoesDeLeitura}
        usedBy={usedBy}
        avatarsInUse={avatarsInUse}
        perspective={perspective}
        className={className}
      />
    );
  }

  /* ── Grid: compacto, espelha o PersonaCard ── */
  return (
    <Card className={cn(GRID_CARD, onClick && GRID_CARD_CLICAVEL, className)} onClick={onClick}>
      {/* O crachá, no canto superior direito: o MESMO `AgentBadge` da ficha,
          com a classe só em ícone (16/09). */}
      <span
        className="absolute right-4 top-4 z-10 flex items-center gap-2"
        /* O `span` segura o clique do checkbox: o card inteiro abre, e marcar não é abrir. */
        onClick={selecao ? (e) => e.stopPropagation() : undefined}
      >
        <AgentBadge kind={expert.kind} />
        {selecao && (
          <Checkbox
            checked={selecao.marcado}
            onCheckedChange={(v) => selecao.onChange(v === true)}
            aria-label={`Selecionar ${expert.name}`}
          />
        )}
      </span>
      {/* Topo: só o avatar; coroa de lead sobreposta no canto. */}
      <div className="relative mb-3 w-fit">
        <div className={cn("flex size-10 items-center justify-center overflow-hidden rounded-full", TONE_BG[expert.tone])}>
          <img
            src={avatarSrc}
            alt={expert.name}
            className={expert.avatarUrl ? "size-full object-cover" : "size-8"}
          />
        </div>
        {leadTitle && (
          <Tooltip>
            <TooltipTrigger asChild>
              {/* Tokens, não a paleta crua (2026-09-08): `bg-amber-500` mais
                  dois `oklch()` literais para o anel vinham do HEAD e travavam
                  a guarda do DS no arquivo inteiro. O âmbar da coroa é o
                  `warning` do tema, e o anel é a cor do CARTÃO em que ela
                  pousa, que já vira sozinho no escuro. */}
              <span className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full border-2 border-card bg-warning text-warning-foreground">
                <Crown className="size-3" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">Lead do squad</TooltipContent>
          </Tooltip>
        )}
      </div>
      {/* Nome + papel visíveis no card. (Lead sem cargo cai no nome + coroa; a ficha
          v3 entrega o cargo ausente como "", que conta como sem cargo.) */}
      <CardTitle size="sm" lines={1}>
        {isNotProvided(leadTitle) || !leadTitle?.trim() ? expert.name : leadTitle}
      </CardTitle>
      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{expert.role}</p>
      {/* Rodapé: habilidades. */}
      {skills.length > 0 && (
        <div className="mt-auto w-full pt-2">
          <SkillIconChips
            skills={skills}
            max={3}
            className="flex-wrap"
            chipClassName="group-hover:border-primary/30"
          />
        </div>
      )}
    </Card>
  );
}

/**
 * A persona na grade de Agentes: a PESSOA, com o grupo de /personas de onde ela
 * veio no lugar do papel (14/09). Até então a grade mostrava o grupo, com três
 * rostos, a tag do cliente e a contagem, e abria o modal de /personas; agora a
 * persona é um agente como os outros, e o card abre a ficha dela ao lado.
 *
 * Mesma casca do card do agente (`GRID_CARD`), sem crachá e sem métodos: a
 * persona não tem arquétipo nem repertório.
 */
export function PersonaAgentCard({
  persona,
  onClick,
  className,
}: {
  persona: PersonaMember;
  onClick?: () => void;
  className?: string;
}) {
  const { user, group } = persona;
  return (
    <Card className={cn(GRID_CARD, onClick && GRID_CARD_CLICAVEL, className)} onClick={onClick}>
      {/* O mesmo crachá do card do agente, no mesmo canto (16/09): em "Todos"
          as três classes dividem a grade, e o ícone diz qual é qual. */}
      <span className="absolute right-4 top-4 z-10">
        <AgentBadge kind="persona" />
      </span>
      <div className="mb-3 flex size-10 items-center justify-center overflow-hidden rounded-full bg-accent/20">
        <img src={personaAvatarSrc(user)} alt={user.nome} className="size-8" />
      </div>
      <CardTitle size="sm" lines={1}>
        {user.nome}
      </CardTitle>
      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{group.label}</p>
    </Card>
  );
}

/**
 * O orquestrador do squad aberto na grade de Agentes do Studio (20/10): primeiro da
 * grade, na mesma casca dos vizinhos. O crachá é o "Orquestrador" âmbar da Mesa, não um
 * `AgentBadge`: ele não é classe de agente do acervo. Sem checkbox — não se arquiva nem
 * se exclui.
 */
export function OrchestratorAgentCard({
  titulo,
  onClick,
}: {
  titulo: string;
  onClick: () => void;
}) {
  return (
    <Card className={cn(GRID_CARD, GRID_CARD_CLICAVEL)} onClick={onClick}>
      <span className="absolute right-4 top-4 z-10">
        <Badge variant="custom" tone="amber" className="h-4 px-1.5 py-0 text-tiny font-medium">
          Orquestrador
        </Badge>
      </span>
      <div className="mb-3">
        <OrchestratorFace titulo={titulo} size="sm" />
      </div>
      <CardTitle size="sm" lines={1}>
        {titulo}
      </CardTitle>
      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
        Orquestrador deste squad
      </p>
    </Card>
  );
}

/**
 * Habilidades como ícones — nome no tooltip. Informativo (não clicável);
 * compartilhado entre o AgentCard e a revisão da triagem (SquadPlanReview).
 */
export function SkillIconChips({
  skills,
  max,
  className,
  chipClassName,
}: {
  skills: ExpertSkill[];
  /** Quantos ícones aparecem; o resto vira "+N" (16/09: sete ícones num card
      da grade quebravam em duas linhas e diziam só "sete"). Omitido, todos. */
  max?: number;
  className?: string;
  chipClassName?: string;
}) {
  const visiveis = max !== undefined && skills.length > max ? skills.slice(0, max) : skills;
  const restantes = skills.slice(visiveis.length);
  return (
    <div className={cn("flex items-center gap-1", className)}>
      {visiveis.map((skill) => {
        const Icon = SKILL_ICONS[skill.icon];
        return (
          <Tooltip key={skill.id}>
            <TooltipTrigger asChild>
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors",
                  chipClassName,
                )}
              >
                <Icon className="size-3.5" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">{skill.name}</TooltipContent>
          </Tooltip>
        );
      })}
      {/* O "+N" fala como as contagens do rodapé dos outros cards
          (`CatalogCard`: `text-tiny text-muted-foreground`). O tooltip lista o
          que ficou de fora, como cada ícone diz o seu nome. */}
      {restantes.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="pl-0.5 text-tiny tabular-nums text-muted-foreground">
              +{restantes.length}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[240px]">
            {restantes.map((s) => s.name).join(" · ")}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

/* ── A imagem do perfil, e a porta para trocá-la ──────────────────────────
   A caixa é FIXA em 151×372, e é isso que faz duas fichas terem a mesma
   ilustração no mesmo tamanho. Antes a imagem era `absolute inset-0` +
   `object-contain`, o que a fazia escalar com a ALTURA DO CARD: o Analisador de
   Padrões (2 métodos) desenhava a figura a ~310px e o Analista de Mercado (7
   métodos + 12 dossiês) a ~490px, com o mesmo arquivo. O truque existia para a
   imagem não inflar a linha; o preço era a escala depender de quantos métodos o
   agente declara, que é uma variável sem nenhuma relação com a arte.

   As 49 ilustrações são 268×660 (proporção 0.406, idêntica em todas), então a
   altura sai da largura: 151 pede exatamente 372 — sem corte e sem tarja. Os
   dois números andam juntos: mexer num sem o outro volta a deformar ou a
   letterboxar. 151 é o teto de 216 menos 30%, pedido depois de ver 216 na tela:
   a 216 a arte virava o assunto do card, e o assunto é a lente do agente.

   `object-contain` fica como rede para a imagem TROCADA pelo usuário, que pode
   chegar em qualquer proporção — ela cabe na caixa em vez de esticar.

   `onChangeImage` é o que separa ver de editar: com ele a imagem vira alvo — o
   hover esmaece a arte e revela a câmera, o gesto que já se conhece de foto de
   perfil. Sem ele, nenhuma affordance aparece: oferecer o hover a quem não pode
   trocar seria prometer uma porta que não abre. ── */
function AgentImage({
  name,
  tone,
  bodySrc,
  avatarSrc,
  onChangeImage,
  onPickAvatar,
}: {
  name: string;
  tone: ExpertTone;
  bodySrc: string | null;
  avatarSrc: string;
  /** Envio de arquivo: a ficha sem modo de edição. */
  onChangeImage?: (file: File) => void;
  /** Biblioteca de avatares prontos: a ficha em edição (16/09). Quando
      presente, o clique a abre em vez do seletor de arquivo. */
  onPickAvatar?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const imagem = bodySrc ? (
    <img
      src={bodySrc}
      alt={name}
      width={151}
      height={372}
      className="h-[372px] w-[151px] object-contain"
      loading="lazy"
    />
  ) : (
    <span
      className={cn(
        "flex size-28 items-center justify-center overflow-hidden rounded-full",
        TONE_BG[tone],
      )}
    >
      <img src={avatarSrc} alt={name} className="size-24" />
    </span>
  );

  /* `items-start`: a camada abraça a figura em vez de esticar até o pé do
     card. Em edição ela é um `<button>`, e botão esticado CENTRALIZA o próprio
     conteúdo: a ficha em edição é mais alta que a de leitura, então a mesma
     arte descia alguns pixels ao entrar em edição, com o fundo de hover e a
     câmera pintando uma caixa alta em vez da figura (usuário, 18/09). */
  const moldura = bodySrc
    ? "relative flex shrink-0 items-start justify-center"
    : "relative mx-auto shrink-0 sm:mx-0";
  const camada = "group/img relative block";

  if (!onChangeImage && !onPickAvatar) {
    return (
      <div className={moldura}>
        <div className={camada}>{imagem}</div>
      </div>
    );
  }

  return (
    <div className={moldura}>
      <button
        type="button"
        onClick={() => (onPickAvatar ? onPickAvatar() : inputRef.current?.click())}
        aria-label={`Trocar imagem de ${name}`}
        aria-haspopup={onPickAvatar ? "dialog" : undefined}
        className={cn(
          camada,
          "cursor-pointer overflow-hidden rounded-xl outline-none",
          "focus-visible:ring-2 focus-visible:ring-ring/50",
        )}
      >
        {/* Três camadas, e a ordem importa. O fundo é `bg-accent/10`, a MESMA
            superfície de hover do item de lista e do botão ghost, para o gesto
            se reconhecer como clique e não como um estado inventado aqui. Era
            `bg-accent` cheio, e o hover pintava um bloco azul sólido atrás da
            figura (usuário, 16/09). Ele fica ATRÁS da arte: a ilustração
            esmaece SOBRE a superfície em vez de sumir debaixo dela, que é o que
            mantém a pessoa reconhecendo de quem é a ficha enquanto troca a
            imagem. */}
        <span className="pointer-events-none absolute inset-0 bg-accent/10 opacity-0 transition-opacity duration-200 group-hover/img:opacity-100" />
        <span className="relative block transition-opacity duration-200 group-hover/img:opacity-20">
          {imagem}
        </span>
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover/img:opacity-100">
          <Camera className="size-7 text-muted-foreground" />
        </span>
      </button>
      {onChangeImage && !onPickAvatar && (
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onChangeImage(file);
          /* Zera para o mesmo arquivo poder ser escolhido de novo — sem isto,
             reescolher a mesma imagem não dispara `change`. */
          e.target.value = "";
        }}
      />
      )}
    </div>
  );
}

/**
 * Um campo da ficha editável NO LUGAR: o texto e a entrada são a mesma caixa.
 *
 * A tipografia vem de fora (`className`), então o nome segue com o corpo do
 * `Heading h4` e a descrição com o do parágrafo: a caixa muda, o texto não
 * pula. A borda é discreta e o foco acende o `bg-accent/10` das linhas do app.
 *
 * É CONTROLADO, sem rascunho próprio (2026-09-09). Antes ele guardava o valor
 * e gravava no blur, porque a ficha estava sempre editável e não havia um
 * momento de "pronto". Com o botão Editar/Salvar esse momento existe, e o
 * rascunho subiu para a ficha inteira: um nome e uma descrição que se
 * contradizem entre si nunca chegam à loja pela metade, e "Cancelar" desfaz os
 * dois de uma vez. Uma caixa que guarda o próprio valor por baixo de um
 * rascunho de cima são duas verdades para o mesmo campo.
 */
function CampoDaFicha({
  rotulo,
  valor,
  onChange,
  multilinha = false,
  placeholder,
  className,
}: {
  /** Nome acessível: não há label visível, o campo É o texto. */
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  multilinha?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const comum = cn(
    "w-full resize-none rounded-md border border-border bg-background px-1.5 py-0.5",
    "outline-none transition-colors hover:bg-accent/10 focus:bg-accent/10",
    "focus-visible:ring-2 focus-visible:ring-ring/50",
    className,
  );

  if (multilinha) {
    return (
      /* O `Textarea` do DS, e não uma `<textarea>` à mão (usuário, 16/09): é
         ele que cresce com o texto (`field-sizing-content`) e para em 10
         linhas, com scroll daí em diante. A cópia daqui crescia sem teto e com
         `overflow-hidden`, e um ponto de vista longo virava a página inteira.
         O `comum` só troca a pele e a medida (`min-h-0`: a descrição de uma
         linha não nasce com a altura mínima do DS). */
      <Textarea
        aria-label={rotulo}
        value={valor}
        placeholder={placeholder}
        rows={1}
        onChange={(e) => onChange(e.target.value)}
        className={cn(comum, "min-h-0")}
      />
    );
  }
  return (
    <input
      type="text"
      aria-label={rotulo}
      value={valor}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={comum}
    />
  );
}

/**
 * Uma seção de prosa da ficha: o ponto de vista ou o raciocínio (15/09).
 *
 * Só existe em edição (usuário, 16/09): é o prompt do agente, e fora da
 * edição ele ocupava a ficha inteira com uma prosa que ninguém lê ali. A caixa
 * mostra o markdown cru, porque é isso que o card guarda e o motor lê: um
 * editor que escondesse a marcação gravaria outra coisa.
 */
function SecaoDeProsa({
  rotulo,
  rotuloDoCampo,
  texto,
  placeholder,
  onChange,
}: {
  rotulo: string;
  rotuloDoCampo: string;
  texto: string;
  placeholder: string;
  onChange: (texto: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className={ROTULO_DE_SECAO}>{rotulo}</p>
      <CampoDaFicha
        rotulo={rotuloDoCampo}
        valor={texto}
        onChange={onChange}
        multilinha
        placeholder={placeholder}
        className="text-small text-foreground"
      />
    </div>
  );
}

/** O estado inicial da edição: o que a ficha mostra hoje, campo a campo. */
function rascunhoDe(
  expert: Expert,
  skills: ExpertSkill[],
  perspective: AgentPerspective | undefined,
): AgentDraft {
  return {
    name: expert.name,
    description: expert.description,
    kind: expert.kind ?? "expert",
    ...(expert.avatarUrl ? { avatarUrl: expert.avatarUrl } : {}),
    methodSlugs: skills.map((s) => s.id),
    ...(perspective ? { perspective } : {}),
  };
}

/** O rascunho é igual ao agente salvo? Comparação campo a campo: `AgentDraft`
    é raso (dois textos, uma classe, um avatar, uma lista de slugs e o par da
    prosa), e uma igualdade estrutural genérica só esconderia isso. `undefined`
    e `""` contam como o mesmo vazio, porque a ficha zera campo digitando. */
function mesmoRascunho(a: AgentDraft, b: AgentDraft): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.kind === b.kind &&
    (a.avatarUrl ?? "") === (b.avatarUrl ?? "") &&
    a.methodSlugs.length === b.methodSlugs.length &&
    a.methodSlugs.every((slug, i) => slug === b.methodSlugs[i]) &&
    (a.perspective?.pointOfView ?? "") === (b.perspective?.pointOfView ?? "") &&
    (a.perspective?.reasoning ?? "") === (b.perspective?.reasoning ?? "")
  );
}

/* Uma referência ESTÁVEL para a ausência de catálogo: `= []` no parâmetro cria
   um array novo a cada render, e o `useMemo` que indexa os métodos recalcularia
   sempre. */
const SEM_METODOS: readonly AgentMethodOption[] = [];

/* ── Detail: perfil completo no modo explorar — imagem de corpo inteiro à
   esquerda do grupo de conteúdo (fallback: avatar circular quando não há
   ilustração oficial, ex.: expert criado pelo usuário). ── */
function AgentDetailCard({
  expert,
  skills,
  avatarSrc,
  bodySrc,
  onSkillClick,
  onChangeImage,
  onSaveAgent,
  methodCatalog = SEM_METODOS,
  methodCatalogStatus,
  editarAoAbrir,
  onEditingEnd,
  confirmarDescarte,
  onArchive,
  onDelete,
  onOpenEditor,
  acoesDeLeitura,
  usedBy,
  avatarsInUse,
  perspective,
  className,
}: {
  expert: Expert;
  skills: ExpertSkill[];
  avatarSrc: string;
  bodySrc: string | null;
  onSkillClick?: (skill: ExpertSkill) => void;
  onChangeImage?: (file: File) => void;
  /** Presente = a ficha ganha o botão Editar/Salvar. Ausente = consulta. É a
      diferença entre o compor, onde se autora, e a biblioteca, onde se lê.
      `false` recusa a gravação e mantém a ficha em edição. */
  onSaveAgent?: (rascunho: AgentDraft) => boolean | void | Promise<boolean | void>;
  /** Confirmação antes de descartar um rascunho alterado (ver `AgentCardProps`). */
  confirmarDescarte?: () => Promise<boolean>;
  /** Arquivar, excluir e as ações de leitura (ver `AgentCardProps`). */
  onArchive?: () => void;
  onDelete?: () => void;
  onOpenEditor?: () => void;
  acoesDeLeitura?: ReactNode;
  methodCatalog?: readonly AgentMethodOption[];
  methodCatalogStatus?: EstadoDoCatalogo;
  /** A ficha abre JÁ em edição (11/09): é como "Editar agente" do menu do
      assento chega aqui, e como o agente recém-criado nasce. Só vale com
      `onSaveAgent`. */
  editarAoAbrir?: boolean;
  /** A edição terminou, por Salvar (`true`) ou Cancelar (`false`). É o que
      devolve quem veio da mesa para o Workflows. */
  onEditingEnd?: (salvou: boolean) => void;
  /** Os squads que usam o agente — o "Usado por" do canto (11/09). */
  usedBy?: readonly string[];
  avatarsInUse?: ReadonlySet<string>;
  /** Ponto de vista e raciocínio, da prosa do card (15/09). */
  perspective?: AgentPerspective;
  className?: string;
}) {
  const podeAutorar = Boolean(onSaveAgent);
  const [editando, setEditando] = useState(Boolean(editarAoAbrir));
  const [rascunho, setRascunho] = useState<AgentDraft>(() =>
    rascunhoDe(expert, skills, perspective),
  );
  const [escolhendoMetodo, setEscolhendoMetodo] = useState(false);
  const [escolhendoAvatar, setEscolhendoAvatar] = useState(false);

  /* Trocar de agente com a ficha aberta FECHA a edição (ou a ABRE, quando o
     agente novo chega com `editarAoAbrir`). O rascunho é do agente que estava
     na tela, e levá-lo para o próximo escreveria o nome de um em cima do
     outro — a árvore à esquerda troca a ficha com um clique só. */
  useEffect(() => {
    setEditando(Boolean(editarAoAbrir));
    if (editarAoAbrir) setRascunho(rascunhoDe(expert, skills, perspective));
    setEscolhendoMetodo(false);
    // `expert`/`skills` de propósito fora: o rascunho só se reabre quando o
    // AGENTE troca ou o pedido chega, não a cada re-render da lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expert.id, editarAoAbrir]);

  /* A régua do "tem alteração na tela": o rascunho contra o agente como ele
     está salvo. Não há um segundo estado para manter em dia — o salvo é o
     próprio `expert`/`skills` que chegam por prop, e depois de gravar os dois
     voltam a coincidir sozinhos. */
  const salvo = useMemo(
    () => rascunhoDe(expert, skills, perspective),
    [expert, skills, perspective],
  );
  const sujo = !mesmoRascunho(rascunho, salvo);

  const terminar = (salvou: boolean) => {
    setEditando(false);
    onEditingEnd?.(salvou);
  };

  /* Descartar PERGUNTA quando há alteração na tela (21/09): o rascunho não
     tem onde ser recuperado, e até aqui o gesto era indistinguível de salvar —
     os dois fechavam a ficha e devolviam a mesa. Sem `confirmarDescarte` (a
     biblioteca, que só lê, e os testes que montam a ficha sozinha) o descarte
     segue direto, como antes. */
  const descartar = async () => {
    if (sujo && confirmarDescarte && !(await confirmarDescarte())) return;
    terminar(false);
  };

  const emEdicao = podeAutorar && editando;

  const catalogoPorSlug = useMemo(
    () => new Map(methodCatalog.map((m) => [m.slug, m])),
    [methodCatalog],
  );
  const skillPorSlug = useMemo(() => new Map(skills.map((s) => [s.id, s])), [skills]);
  const metodosNaFicha = emEdicao ? rascunho.methodSlugs : skills.map((s) => s.id);

  /** Nome, texto e ícone de um método do repertório — venha ele do vínculo que
      a API já trouxe, ou da biblioteca, quando acabou de ser escolhido. */
  const metodoDaFicha = (slug: string) => {
    const doAgente = skillPorSlug.get(slug);
    const daBiblioteca = catalogoPorSlug.get(slug);
    return {
      nome: doAgente?.name ?? daBiblioteca?.name ?? slug,
      texto: doAgente?.description || daBiblioteca?.description || "",
      /* `analysis` é o MESMO fallback do motor (`_ICONE_PADRAO`, em
         `catalog_profiles.py`): um método cadastrado agora ainda não tem
         entrada no mapa de ícones, e um genérico é melhor que um buraco. */
      Icon: SKILL_ICONS[doAgente?.icon ?? "analysis"],
    };
  };

  const nomeLimpo = rascunho.name.trim();
  const podeSalvar = nomeLimpo.length > 0;

  const abrirEdicao = () => {
    setRascunho(rascunhoDe(expert, skills, perspective));
    setEditando(true);
  };
  const salvar = async () => {
    /* Guarda de fundo: com `aria-disabled` o `Button` do DS já barra o clique
       (e o Enter e o Espaço) antes daqui, e o tooltip do motivo fica
       alcançável por mouse e por teclado. */
    if (!podeSalvar) return;
    /* ESPERA a gravação. Ela deixou de ser um dispatch síncrono e virou ida à rota
       (`studio-agentes-sem-mock`): sem o `await`, a promessa seria um valor truthy, a
       recusa do servidor chegaria tarde demais e a ficha já teria fechado — exatamente o
       sintoma que o retorno `false` foi criado para evitar em 21/09. */
    const gravou = await onSaveAgent?.({
      name: nomeLimpo,
      description: rascunho.description.trim(),
      kind: rascunho.kind,
      ...(rascunho.avatarUrl ? { avatarUrl: rascunho.avatarUrl } : {}),
      methodSlugs: rascunho.methodSlugs,
      ...(rascunho.perspective ? { perspective: rascunho.perspective } : {}),
    });
    /* Quem grava pode RECUSAR (`false`), e aí a ficha fica onde está, com o
       rascunho na tela. Fechar assim mesmo era o caminho em que a edição
       sumia sem dizer nada. */
    if (gravou === false) return;
    terminar(true);
  };
  const mudarPerspectiva = (parcial: Partial<AgentPerspective>) =>
    setRascunho((r) =>
      r.perspective ? { ...r, perspective: { ...r.perspective, ...parcial } } : r,
    );
  const usarMetodo = (slug: string) => {
    setRascunho((r) =>
      r.methodSlugs.includes(slug) ? r : { ...r, methodSlugs: [...r.methodSlugs, slug] },
    );
    setEscolhendoMetodo(false);
  };

  /* A troca da imagem é um CAMPO, e por isso segue o modo: onde a ficha autora,
     o alvo só acende com a edição ligada, e abre a biblioteca de avatares
     prontos (16/09). Quem passa `onChangeImage` sem `onSaveAgent` (ficha sem
     modo) continua com o envio de arquivo, sempre disponível. */
  const trocarImagem = onChangeImage && !podeAutorar ? onChangeImage : undefined;
  /* Em edição a ficha mostra o avatar do RASCUNHO: o escolhido aparece na
     hora, e Cancelar o desfaz junto com o resto. O corpo sai do mesmo
     basename (`expertBodySrc`). */
  const avatarDoRascunho =
    emEdicao && rascunho.avatarUrl && rascunho.avatarUrl !== expert.avatarUrl
      ? rascunho.avatarUrl
      : undefined;
  const avatarNaFicha = avatarDoRascunho ?? avatarSrc;
  const corpoNaFicha = avatarDoRascunho
    ? expertBodySrc({ ...expert, avatarUrl: avatarDoRascunho })
    : bodySrc;

  /* "Squads que usam este agente": o vínculo reverso, no padrão de "Agentes que
     usam este dossiê" (KNOWLEDGE de 03/09), uma contagem, uma entidade e o ícone
     da seção dela. Mora na linha do nome, à direita, antes das ações (usuário,
     23/09); de 16/09 a 23/09 era uma barra fora do cartão. */
  const usadoPor = usedBy && usedBy.length > 0 && (
    <UsedByMenu
      items={usedBy}
      icon={<Astroid />}
      label="Squads que usam este agente"
      noun="squad"
    />
  );

  /* O mesmo botão vira o outro: "Editar" abre a ficha, "Salvar" a fecha
     gravando; "Cancelar" ao lado porque um modo que só se sai gravando obriga
     a salvar para desistir. Moram na linha do NOME, à direita, dentro do
     cartão (usuário, 23/09), como as da ficha do squad; antes foram do pé do
     cartão (16/09) e de baixo dele (23/09, de manhã). Em `sm`. */
  const acoes = !podeAutorar ? (acoesDeLeitura ?? null) : (
    <>
      {editando ? (
        <>
          <Button variant="ghost" size="sm" onClick={() => void descartar()}>
            Cancelar
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* Primário (usuário, 16/09): é o gesto que encerra a edição. */}
              <Button size="sm" aria-disabled={!podeSalvar} onClick={() => void salvar()}>
                <Check />
                Salvar
              </Button>
            </TooltipTrigger>
            {!podeSalvar && (
              <TooltipContent side="left">Preencha o nome do agente.</TooltipContent>
            )}
          </Tooltip>
        </>
      ) : (
        <>
          {/* Ícones com tooltip (15/10), na ordem da ficha do squad: Arquivar, Excluir e
              Editar conteúdo. Os dois primeiros à esquerda: são os gestos raros. */}
          {onArchive && (
            <IconButton size="sm" label="Arquivar" onClick={onArchive}>
              <Archive />
            </IconButton>
          )}
          {onDelete && (
            <IconButton
              size="sm"
              label="Excluir"
              className="text-muted-foreground hover:text-destructive"
              onClick={onDelete}
            >
              <Trash2 />
            </IconButton>
          )}
          {onOpenEditor && (
            <IconButton size="sm" label="Abrir editor completo" onClick={onOpenEditor}>
              <Maximize2 />
            </IconButton>
          )}
          <IconButton size="sm" label="Editar conteúdo" onClick={abrirEdicao}>
            <Pencil />
          </IconButton>
        </>
      )}
    </>
  );

  /* O que o acervo sabe sobre a peça (§6.9). Substituiu a fila que
     achatava TRÊS taxonomias numa linha só — arquétipo, área e traços
     livres. O crachá é o MESMO `AgentBadge` do card da grade (12/09),
     na forma COM NOME (17/09): aqui ele abre uma linha de crachás, e os
     vizinhos são texto. No card da grade segue só o ícone. O seletor
     "Tipo do agente" saiu com os arquétipos (reunião técnica de 14/09).

     Os outros três chips seguem de leitura nos dois modos: âmbito e
     validação nascem dormentes no motor (@mock nos dois lados) e a data
     é do sistema. Um campo que a tela deixa escrever e ninguém lê é pior
     que um campo ausente. Mora logo abaixo do nome desde 23/09 (usuário). */
  /* O agente do corpus não tem papel próprio: a vitrine e o estúdio preenchem o
     `role` com a própria descrição (`studioAgentToExpert`), e a ficha mostrava o
     mesmo parágrafo duas vezes (usuário, 23/09). Repetido, o papel some e fica a
     descrição, que é o que se edita. */
  const papelRepete = !expert.role?.trim() || expert.role.trim() === expert.description?.trim();

  const crachas = (
    <div className="flex flex-wrap items-center gap-1.5">
      {emEdicao ? (
        <AgentKindChoice
          value={rascunho.kind}
          onChange={(kind) => setRascunho((r) => ({ ...r, kind }))}
        />
      ) : (
        <AgentBadge kind={expert.kind} comNome />
      )}
      {expert.scope && (
        <Badge variant="outline" size="xs">
          {SCOPE_LABEL[expert.scope]}
        </Badge>
      )}
      {expert.validationState && (
        <Badge variant={VALIDATION_VARIANT[expert.validationState]} size="xs">
          {expert.validationState === "in-use" && expert.sessionCount
            ? `Em uso · ${expert.sessionCount} sessões`
            : VALIDATION_LABEL[expert.validationState]}
        </Badge>
      )}
      {expert.updatedAt && (
        <span className="text-caption text-muted-foreground">
          {atualizadoEm(expert.updatedAt)}
        </span>
      )}
    </div>
  );

  const card = (
    <article
      className={cn(
        "relative flex flex-col gap-6 sm:flex-row",
        DETAIL_FRAME,
        className,
      )}
    >
      <AgentImage
        name={expert.name}
        tone={expert.tone}
        bodySrc={corpoNaFicha}
        avatarSrc={avatarNaFicha}
        onChangeImage={trocarImagem}
        onPickAvatar={emEdicao ? () => setEscolhendoAvatar(true) : undefined}
      />

      {/* Grupo de conteúdo — à direita da imagem */}
      {/* `gap-6` entre as seções e `gap-2.5` entre rótulo e conteúdo: as medidas da
          ficha do squad (usuário, 23/09: "os gaps dos textos parecem muito colados"). */}
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        {/* Sem sobrescrito acima do nome (14/09): ele repetia o nome da aba
            ("Especialistas"/"Stakeholders"), e com "Todos" como padrão a aba
            deixou de dizer de onde a ficha veio. O tipo já está no crachá logo
            abaixo. */}
        <div className="flex flex-col gap-2">
          {/* Em edição cada campo vira o controle que o DADO pede: nome e
              descrição são texto e viram caixa no lugar. O papel fica de fora
              porque não é do agente — vem do catálogo, e o `StudioAgent` não
              tem onde guardá-lo. Prometer a edição dele seria prometer uma
              gravação que não acontece. O tipo também saiu (15/09): ver o
              `AgentBadge`. */}
          {emEdicao ? (
            <>
              <div className="flex items-center gap-3">
                <CampoDaFicha
                  rotulo="Nome do agente"
                  valor={rascunho.name}
                  onChange={(v) => setRascunho((r) => ({ ...r, name: v }))}
                  className="min-w-0 flex-1 font-dm-sans text-[24px] font-semibold leading-tight tracking-[-0.02em]"
                />
                <div className="flex shrink-0 items-center gap-2">
                  {usadoPor}
                  {acoes}
                </div>
              </div>
              {crachas}
              {!papelRepete && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <p className="w-fit cursor-help text-small text-foreground/80">
                      {expert.role}
                    </p>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-[240px]">
                    O papel vem do catálogo e não se edita na ficha.
                  </TooltipContent>
                </Tooltip>
              )}
              <CampoDaFicha
                rotulo="Descrição do agente"
                valor={rascunho.description}
                onChange={(v) => setRascunho((r) => ({ ...r, description: v }))}
                multilinha
                className="text-small text-muted-foreground"
              />
            </>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Heading variant="h4" as="h3" className="min-w-0 flex-1">
                  {expert.name}
                </Heading>
                {(usadoPor || acoes) && (
                  <div className="flex shrink-0 items-center gap-2">
                    {usadoPor}
                    {acoes}
                  </div>
                )}
              </div>
              {crachas}
              {!papelRepete && <p className="text-small text-foreground/80">{expert.role}</p>}
              <p className="text-small text-muted-foreground">{expert.description}</p>
            </>
          )}
        </div>

        {/* Ponto de vista e raciocínio (reunião técnica de 14/09: o agente se
            configura pelo que ele enxerga e por como pensa, não por uma
            descrição sintética). São as seções `## Sua lente` e `## Seu
            processo padrão` do card, que o motor já lê como prompt: ver
            `studio/lib/agent-persona.ts`. Só onde a ficha conhece a prosa, e
            SÓ EM EDIÇÃO (usuário, 16/09): em leitura a ficha é nome, papel,
            descrição e métodos; o prompt aparece quando se vai mexer nele. */}
        {emEdicao && rascunho.perspective && (
          /* Sem linha acima (usuário, 16/09): os rótulos das seções já as
             separam, como em Métodos. */
          <div className="flex flex-col gap-4">
            <SecaoDeProsa
              rotulo="Ponto de vista"
              rotuloDoCampo="Ponto de vista do agente"
              texto={rascunho.perspective.pointOfView}
              placeholder="O que este agente prioriza e o que ignora de propósito"
              onChange={(pointOfView) => mudarPerspectiva({ pointOfView })}
            />
            <SecaoDeProsa
              rotulo="Raciocínio"
              rotuloDoCampo="Raciocínio do agente"
              texto={rascunho.perspective.reasoning}
              placeholder="Os passos que este agente segue para responder"
              onChange={(reasoning) => mudarPerspectiva({ reasoning })}
            />
          </div>
        )}

        {/* Sem a linha acima e em quatro colunas (usuário, 16/09): o rótulo
            "Métodos" já separa a seção, e a linha empurrava a grade para longe
            da descrição. */}
        <div className="flex flex-col gap-2.5">
          <p className={ROTULO_DE_SECAO}>Métodos</p>
          {/* Agente sem método: em leitura a grade vazia deixava o rótulo solto, como se
              a ficha tivesse falhado em carregar. Em edição o fantasma de adicionar já
              ocupa o lugar. */}
          {!emEdicao && metodosNaFicha.length === 0 && (
            <p className="text-caption text-muted-foreground">Sem métodos no repertório.</p>
          )}
          <div className="grid grid-cols-4 gap-2">
            {metodosNaFicha.map((slug) => {
              const { nome, texto, Icon } = metodoDaFicha(slug);
              /* Em edição o quadro deixa de ser um botão: ele não abre mais o
                 card do método (o painel trocaria a ficha e levaria o rascunho
                 junto) e passa a carregar o "tirar do repertório". Botão dentro
                 de botão não é HTML válido, então o quadro vira caixa. */
              if (emEdicao) {
                return (
                  <div
                    key={slug}
                    className="relative flex flex-col items-center gap-1.5 rounded-lg border border-border p-2.5 text-center"
                  >
                    <Icon className="size-5 text-muted-foreground" />
                    <span className="text-caption leading-tight text-foreground">{nome}</span>
                    <IconButton
                      label={`Tirar ${nome} do repertório`}
                      variant="ghost"
                      size="xs"
                      className="absolute right-0.5 top-0.5"
                      onClick={() =>
                        setRascunho((r) => ({
                          ...r,
                          methodSlugs: r.methodSlugs.filter((s) => s !== slug),
                        }))
                      }
                    >
                      <X />
                    </IconButton>
                  </div>
                );
              }
              return (
                <Tooltip key={slug}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        const skill = skillPorSlug.get(slug);
                        if (skill) onSkillClick?.(skill);
                      }}
                      className="flex flex-col items-center gap-1.5 rounded-lg border border-border p-2.5 text-center transition-colors hover:border-primary/40 hover:bg-accent/5"
                    >
                      <Icon className="size-5 text-muted-foreground" />
                      <span className="text-caption leading-tight text-foreground">{nome}</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[220px]">
                    {texto}
                  </TooltipContent>
                </Tooltip>
              );
            })}
            {emEdicao && (
              <Button
                variant="dashed"
                onClick={() => setEscolhendoMetodo(true)}
                /* A pele tracejada é a variant do DS; da grade de métodos vem
                   só a medida (`p-2.5`, `text-caption`, ícone de 20px), para o
                   fantasma medir o mesmo que os chips ao lado. `whitespace-normal`
                   porque o rótulo quebra em duas linhas na coluna estreita, e a
                   base do Button não quebra. */
                className="h-auto flex-col gap-1.5 whitespace-normal rounded-lg p-2.5 text-caption leading-tight [&_svg]:size-5"
              >
                <Plus />
                Adicionar método
              </Button>
            )}
          </div>
        </div>
        {/* Aqui ficava o helper "Salvar vale nesta sessão do navegador" (21/09). Ele dizia
            a verdade enquanto a escrita do painel não tinha rota; agora tem
            (`PUT /squad/v1/agents/{slug}`), e mantê-lo seria avisar de uma limitação que
            deixou de existir. ASM-20. */}
      </div>

      {podeAutorar && (
        <AvatarLibraryDialog
          open={escolhendoAvatar}
          onOpenChange={setEscolhendoAvatar}
          atual={rascunho.avatarUrl}
          agenteId={expert.id}
          emUso={avatarsInUse}
          onPick={(avatar) => setRascunho((r) => ({ ...r, avatarUrl: avatar.avatarUrl }))}
        />
      )}

      {podeAutorar && (
        <PickMethodDialog
          aberto={escolhendoMetodo}
          disponiveis={methodCatalog.filter((m) => !rascunho.methodSlugs.includes(m.slug))}
          catalogoVazio={methodCatalog.length === 0}
          carregando={methodCatalogStatus?.loading}
          erro={methodCatalogStatus?.error}
          onPick={usarMetodo}
          onClose={() => setEscolhendoMetodo(false)}
        />
      )}
    </article>
  );

  return card;
}
