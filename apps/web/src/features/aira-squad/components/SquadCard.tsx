import { Astroid } from "@/components/icons/astroid";
import { Badge } from "@aira/ui/components/badge";
import { Chip } from "@aira/ui/components/chip";
import { Card, CardTitle } from "@aira/ui/components/card";
import { Checkbox } from "@aira/ui/components/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { audienceTone, describeAudience, type Audience } from "@/lib/audience";
import { cn } from "@/lib/utils";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { expertAvatarSrc } from "../lib/expert-avatar";
import { CrownBadge } from "./CrownBadge";
import { squadCategoryLabel } from "../library/library-nav";
import type { Expert, ExpertSquad } from "../types";

/** Nº fixo de avatares exibidos no grupo (a contagem real fica no rodapé). */
const VISIBLE_MEMBERS = 4;

interface SquadCardProps {
  squad: ExpertSquad;
  /** grid (default): o card da vitrine e da prateleira. row: a MESMA ficha
      deitada — avatares, nome, missão numa linha — para listas dentro de um
      dialog, onde a grade de cards rouba a tela toda. */
  variant?: "grid" | "row";
  /** Catálogo de experts — resolve os membros (ids → perfis) e o lead. */
  experts: Expert[];
  onClick?: () => void;
  /** Situação de publicação. Presente = feed do AUTOR: o badge do canto passa a
      ser a situação, no lugar da categoria temática. `undefined` = vitrine. */
  lifecycle?: "draft" | "published";
  /** Uso real no feed do AUTOR (§8.1 do PRD: item nunca usado e item que
      sustentou 40 sessões não podem parecer a mesma coisa). `undefined` =
      vitrine, não mostra; `null` = rota indisponível, mostra "—". */
  sessions?: { count: number } | null;
  /** A audiência (quem vê e roda, por cliente), como selo no rodapé. Presente = a
      MJV olhando o acervo; `undefined` = o cliente, que só vê o que é seu e para
      quem o selo seria ruído. Quem decide é o chamador (spec 21/09 §5.2). */
  audience?: Audience;
  /** O card selecionável (Arquivados do Squad Studio, 07/10): um checkbox no canto, no
      lugar do badge, para agir sobre vários de uma vez. Marcar não abre o card; o
      clique no resto dele continua abrindo. */
  selecao?: { marcado: boolean; onChange: (marcado: boolean) => void };
  className?: string;
}

/**
 * Card compacto de um squad — variante do AgentCard (mesmos tokens de card)
 * para a home da aba Times da biblioteca. No lugar do avatar único, um grupo
 * de avatares sobrepostos dos membros (lead com coroa); o rodapé traz a
 * contagem de membros com o ícone de squads.
 */
export function SquadCard({
  squad,
  experts,
  variant = "grid",
  onClick,
  lifecycle,
  sessions,
  audience,
  selecao,
  className,
}: SquadCardProps) {
  const members = squad.members
    .map((m) => experts.find((e) => e.id === m.expertId))
    .filter((e): e is Expert => !!e);
  const lead = experts.find((e) => e.id === squad.leadId) ?? null;
  // Lead à frente: topo da pilha (coroa visível) e primeiro avatar do grupo.
  const ordered = lead
    ? [lead, ...members.filter((e) => e.id !== lead.id)]
    : members;

  /* Badge do canto. Na VITRINE é a categoria temática, com o mesmo rótulo das
     tabs (Inovação, Crédito...) e a variante preservando o status: default =
     live; secondary = preview (vitrine comercial ainda não plugada no motor).
     No feed do AUTOR é a SITUAÇÃO de publicação — `lifecycle` presente troca um
     pelo outro, porque o que o autor precisa saber antes de abrir é se aquilo
     está no ar, não de que tema é. */
  const situacao = lifecycle ? (
    <Badge
      variant={lifecycle === "published" ? "success" : "warning"}
      className="h-4 px-1.5 py-0 text-[10px] font-medium"
    >
      {lifecycle === "published" ? "Ativa" : "Rascunho"}
    </Badge>
  ) : null;
  /* Com seleção, o checkbox fica no canto e a situação, quando há, ao lado dele: nas
     abas Ativas e Rascunhos marcar não pode esconder se o squad está no ar. */
  const badge = selecao ? (
    /* O `span` segura o clique: o card inteiro abre, e marcar não é abrir. */
    <span className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
      {situacao}
      <Checkbox
        checked={selecao.marcado}
        onCheckedChange={(v) => selecao.onChange(v === true)}
        aria-label={`Selecionar ${squad.name}`}
      />
    </span>
  ) : situacao ? (
    situacao
  ) : (
    <Badge
      variant={squad.status === "preview" ? "secondary" : "default"}
      className="h-4 px-1.5 py-0 text-[10px] font-medium"
    >
      {squadCategoryLabel(squad.category)}
    </Badge>
  );

  /* Deitado: a mesma anatomia da linha de membro do SquadPlanReview — avatar à
     esquerda, nome e uma linha de descrição no meio, o resto à direita. Sem
     barra de hover: numa lista de escolha o clique na linha JÁ é a ação. */
  if (variant === "row") {
    return (
      <Card
        className={cn(
          "group flex cursor-pointer flex-row items-center gap-3 rounded-xl border-border/50 bg-card px-3 py-2",
          "transition-colors duration-200 hover:border-primary/50 hover:bg-accent/10",
          className,
        )}
        onClick={onClick}
      >
        <SquadMemberAvatars members={ordered} leadId={squad.leadId} />
        <div className="flex w-0 flex-1 flex-col">
          <span className="truncate text-sm text-foreground">{squad.name}</span>
          <span className="truncate text-[10px] leading-tight text-muted-foreground">
            {squad.mission}
          </span>
        </div>
        <span className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
          <Astroid className="size-3 shrink-0" />
          {members.length}
        </span>
        {audience && (
          <Badge variant={audienceTone(audience)} size="2xs" className="shrink-0">
            {describeAudience(audience)}
          </Badge>
        )}
        {badge}
      </Card>
    );
  }

  /* O card inteiro abre (a ficha na biblioteca, o squad no estúdio). A faixa
     de ações no hover (`Editar dados · Editar workflow`, 11/09) saiu em 22/09
     (usuário): o clique já escolhe o squad, e a ficha à direita tem as portas
     de editar conteúdo e abrir o Workflows. */
  const clicavel = Boolean(onClick);

  return (
    <Card
      className={cn(
        "group relative flex h-full flex-col items-start gap-0 rounded-lg border-border bg-card p-4",
        "transition-all duration-300 hover:border-primary/50 hover:bg-accent/10",
        clicavel && "cursor-pointer",
        className,
      )}
      onClick={clicavel ? onClick : undefined}
    >
      <span className="absolute right-4 top-4 z-10">{badge}</span>

      {/* Topo: grupo de avatares dos membros no lugar do avatar único. */}
      <SquadMemberAvatars members={ordered} leadId={squad.leadId} className="mb-3" />

      <CardTitle size="sm" lines={1}>
        {squad.name}
      </CardTitle>
      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{squad.mission}</p>

      {/* Rodapé. Para a MJV (com `audience`) são os CLIENTES associados, em chips,
          no lugar da contagem de membros e do selo "Interno": os
          avatares já dizem quem está na mesa, e o que se procura na estante é
          para quem o squad serve. Para o cliente, que só vê o que é seu, segue a
          contagem de membros com o ícone de squads. */}
      <div className="mt-auto flex w-full min-w-0 items-center gap-2 pt-2">
        {audience ? (
          <ClientesDoSquad audience={audience} />
        ) : (
          <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <Astroid className="size-3 shrink-0" />
            <span>{members.length} membros</span>
          </span>
        )}
        {sessions !== undefined && (
          <span className={cn("shrink-0 text-[10px] text-muted-foreground", audience && "ml-auto")}>
            {!audience && "· "}
            {sessions === null
              ? "—"
              : `${sessions.count} ${sessions.count === 1 ? "sessão" : "sessões"}`}
          </span>
        )}
      </div>
    </Card>
  );
}

/** Quantos chips de cliente o rodapé mostra antes do "+n". */
const CLIENTES_VISIVEIS = 3;

/** Os clientes associados, em chips neutros: até três, e acima disso três mais
    "+n". A todos, nada; sem associação, uma frase. Componente, e não
    `useTenants()` no corpo do card: a lista de clientes só existe sob o
    `TenantsProvider`, e o card do cliente (sem `audience`) não passa por aqui. */
function ClientesDoSquad({ audience }: { audience: Audience }) {
  const { tenants } = useTenants();
  /* O squad de todos não leva selo: o chip "Todos os clientes" pesava mais que o
     nome do squad, e o globo que o substituiu é o ícone da busca na web no processo
     (`ProcessoEmAbas`, `BuscaNaWebToggle`). Sem marca, o rodapé é só a contagem. */
  if (audience.allClients) return null;
  if (audience.tenantIds.length === 0) {
    return <span className="text-[10px] text-muted-foreground">Sem associação</span>;
  }
  const nomes = audience.tenantIds.map((id) => tenants.find((t) => t.id === id)?.name ?? id);
  const resto = nomes.length - CLIENTES_VISIVEIS;
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
      {/* Nome longo trunca no chip e fica inteiro no title: sem isso, saía do card e
          passava por cima da contagem de sessões. */}
      {nomes.slice(0, CLIENTES_VISIVEIS).map((nome) => (
        <Chip key={nome} variant="muted" size="xs" title={nome} className="min-w-0 max-w-full">
          <span className="truncate">{nome}</span>
        </Chip>
      ))}
      {resto > 0 && (
        <Chip variant="muted" size="xs" title={nomes.slice(CLIENTES_VISIVEIS).join(", ")}>
          +{resto}
        </Chip>
      )}
    </span>
  );
}

/**
 * Grupo de avatares sobrepostos dos membros — mesma marca do AvatarGroup das
 * personas (círculos com borda do card), mas com as ilustrações oficiais dos
 * experts. Sempre 4 faces, com o primeiro avatar (lead) no topo da pilha:
 * z-index decrescente faz cada um sobrepor o seguinte, da esquerda p/ direita.
 */
function SquadMemberAvatars({
  members,
  leadId,
  className,
}: {
  members: Expert[];
  leadId: string;
  className?: string;
}) {
  const visible = members.slice(0, VISIBLE_MEMBERS);

  return (
    <div className={cn("flex items-center", className)}>
      <div className="flex -space-x-2">
        {visible.map((expert, index) => {
          const isLead = expert.id === leadId;
          return (
            // Wrapper sem overflow: a coroa do lead fica fora do recorte do círculo.
            // z decrescente: o 1º avatar sobrepõe os demais (cascata p/ a direita).
            <div
              key={expert.id}
              className="relative"
              style={{ zIndex: visible.length - index }}
            >
              <div className="flex size-8 items-center justify-center overflow-hidden rounded-full border-2 border-card bg-muted">
                <img
                  src={expertAvatarSrc(expert)}
                  alt={expert.name}
                  className={expert.avatarUrl ? "size-full object-cover" : "size-6"}
                />
              </div>
              {isLead && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <CrownBadge className="absolute -right-0.5 -top-0.5" />
                  </TooltipTrigger>
                  <TooltipContent side="top">Lead do squad</TooltipContent>
                </Tooltip>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
