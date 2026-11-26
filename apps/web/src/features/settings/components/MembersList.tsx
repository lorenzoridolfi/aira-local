import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Ban, ChevronDown, Crown, MoreVertical, Pencil, RefreshCw, RotateCcw, Search, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@aira/ui/components/checkbox";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@aira/ui/components/accordion";
import { Avatar, AvatarFallback, AvatarImage } from "@aira/ui/components/avatar";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { Input } from "@aira/ui/components/input";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { TableList, TableListRow } from "@aira/ui/components/table-list";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import { toneSurface, toneSurfaceHover, toneSurfaceGroupHover, type Tone } from "@/lib/tone-class";
import { COPY } from "@/lib/ui/copy";

// "customer-member" é o valor canônico (decisão C4); UI mostra "user" como
// label visual — preferência do produto. mjv-* aparecem só com
// source='mjv-team' (drill-in Internos/MJV).
const ROLE_LABEL: Record<Member['role'], string> = {
  "customer-admin": "admin",
  "customer-member": "user",
  "mjv-admin": "admin MJV",
  "mjv-member": "consultor MJV",
};

// isAdminRole / isLastActiveAdmin extraídos pra @/features/settings/lib/members
// (lógica pura, testável sem importar o DS).

// Uma linha, sem CTA: o aviso acionável (com o caminho para contratar mais
// assentos) é renderizado pela TELA, fora do tooltip — link clicável dentro de
// TooltipContent não é alcançável por teclado.
const SEM_ASSENTOS_TOOLTIP = 'Sem assentos disponíveis. Revogue um convite pendente ou contrate mais assentos.';

const LAST_ACCESS_FMT = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

function formatLastAccess(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  const ms = Date.now() - date.getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 60) return min <= 1 ? "agora" : `há ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `há ${d}d`;
  return LAST_ACCESS_FMT.format(date);
}
import type { Member } from "@/features/settings/types";
import type { TenantToolsEnabled } from "@/features/tenants/types";
import { isAdminRole, isLastActiveAdmin } from "@/features/settings/lib/members";
import type { MembersActions, MembersSource } from "@/features/settings/lib/members-permissions";
import { MOCK_MEMBERS, MOCK_MJV_TEAM } from "@/mocks"; // @mock
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { BulkInviteMembersModal, type InviteEntry } from "@/features/tenants/components/BulkInviteMembersModal";
import { useAuth } from "@/providers/AuthProvider";
import { useConfirm } from "@/hooks/use-confirm";
import { MemberAuditPanel } from "./member-accordion/MemberAuditPanel";
import { FeatureToggleMatrix } from "./member-accordion/FeatureToggleMatrix";
import { TenantAssignmentsPanel, summarizeScope } from "./member-accordion/TenantAssignmentsPanel";

// Converte MOCK_MJV_TEAM (shape MjvTeamMember) pra Member shape pra reusar
// o mesmo render de row. Os atributos extras (mjv_scope_tenants, mjv_can_publish)
// são acessados via lookup em MOCK_MJV_TEAM dentro do TenantAssignmentsPanel.
const mjvTeamAsMembers: Member[] = MOCK_MJV_TEAM.map((m) => ({
  id: m.id,
  full_name: m.full_name,
  email: m.email,
  role: m.app_role,
  last_access_at: m.last_access_at,
  status: m.status,
}));

// MVP: cap default quando não há tenant scopado (ex: cliente admin no
// próprio Settings sem multi-tenant). Tenant tem `seats_limit` próprio.
const DEFAULT_SEATS_LIMIT = 10;

interface MembersListProps {
  /** Cap total de assentos do tenant.
   *
   *  - `número` — o teto; o contador mostra `usados/total`.
   *  - `null` — **plano sem teto**. O contador some o denominador e o convite
   *    não ganha cap, exatamente como em `hideSeatsCap`. Hoje só a Visão geral
   *    (`TenantOverviewView`) passa `null`, quando a organização não tem plano.
   *  - `undefined` — não informado; cai no default. */
  seatsLimit?: number | null;
  /** Assentos usados, vindos do backend. `active` + `pending`, a mesma conta que
   *  bloqueia o convite (RN-OAM-010). Quando ausente, cai em `members.length` —
   *  que inclui desabilitados, e é o que o drill-in MJV sempre mostrou. */
  seatsUsed?: number;
  /** Oculta o indicador `X/Y` de assentos. Para pseudo-tenants internos
   *  (ex: "MJV") onde seats como cap pago não se aplica. */
  hideSeatsCap?: boolean;
  /** Quando provido, desabilita ações de convite e mostra tooltip
   *  explicando o motivo (ex: tenant pausado). */
  inviteDisabledReason?: string;
  /** Assentos esgotados: desabilita o convite com tooltip próprio.
   *
   *  ⚠️ Booleano, e não mais um texto em `inviteDisabledReason`, de propósito.
   *  Aquele campo é `string` renderizada dentro de `TooltipContent`, e a saída
   *  para assentos esgotados precisa de um CTA de upgrade — um link clicável
   *  dentro de tooltip quebra a acessibilidade (o `aria-disabled` do botão
   *  existe justamente para o tooltip ser alcançável por teclado; ver o
   *  comentário no bloco do botão). Quem renderiza o aviso acionável é a TELA;
   *  aqui o sinal só desabilita e explica em uma linha.
   *
   *  `inviteDisabledReason` tem PRECEDÊNCIA sobre este: uma organização pausada
   *  continua pausada mesmo que também esteja sem assento, e "contrate mais
   *  assentos" seria um conselho inútil para ela. */
  seatsExhausted?: boolean;
  /** Estado atual do toggle de envio automático de convite. Se omitido,
   *  o toggle não aparece no modal de convite em massa. */
  welcomeEmailEnabled?: boolean;
  /** Callback de mudança do toggle. Compartilhado com o toggle do drill-in
   *  via fonte única (`tenant.welcome_email_auto`). */
  onWelcomeEmailChange?: (next: boolean) => Promise<unknown> | unknown;
  /** Fonte de dados:
   *  - 'customer': customer-* members do tenant (MOCK_MEMBERS).
   *  - 'mjv-team': MJV interno (MOCK_MJV_TEAM mapeado pra Member). */
  source: MembersSource;
  /** Ações disponíveis pro viewer. Quando todas false, a coluna ⋮ some
   *  e o botão Convidar fica desabilitado. */
  actions: MembersActions;
  /** Tenant em foco — usado pra contextualizar feature revokes e workspace_member. */
  tenantId?: string;
  /** Featureflag global do cliente. Mantida por backward-compat: desde o Inc. 3
   *  ela NÃO influencia mais o toggle individual (a flag global é bulk-apply via
   *  cascata, não teto). O JSDoc anterior prometia "força off+disabled", o que
   *  deixou de ser verdade quando o override individual virou independente. */
  toolsEnabled?: TenantToolsEnabled;
  /** Override da lista de members. Quando provido, ignora MOCK_* da fonte.
   *  Usado quando o componente é embedado (ex: equipe MJV num tenant). */
  members?: Member[];
  /** Oculta a barra superior (busca + chips de admin/user + Convidar).
   *  Usado quando o componente é embedado dentro de um accordion. */
  hideHeader?: boolean;
  /** Quando provido, substitui o mock de invite — chama o backend real. */
  /** Quando provido, substitui o mock de invite — chama o backend real.
   *  Sem `name`: o nome é escolhido pela pessoa convidada, no aceite (D7). */
  onInvite?: (items: Array<{ email: string; role: string }>) => Promise<void>;
  /** Quando provido, persiste a troca de role no backend. Sem ele, a
   *  alteração fica só no estado local (modo mock). */
  onChangeRole?: (memberId: string, role: string) => Promise<void>;
  /** Quando provido, persiste a remoção (soft delete) no backend. Sem ele,
   *  a remoção fica só no estado local (modo mock). */
  onRemove?: (memberId: string) => Promise<void>;
  /** Quando provido, persiste a desativação no backend (mjv-admin only). */
  onDeactivate?: (memberId: string) => Promise<void>;
  /** Quando provido, persiste a reativação no backend (mjv-admin only). */
  onReactivate?: (memberId: string) => Promise<void>;
  /** Quando provido, persiste mudança de feature flags no backend. */
  onFeatureFlagChange?: (memberId: string, flags: Array<{ name: string; enable: boolean }>) => Promise<void>;
  /** Callback direto para toggle de role via ícone. Quando provido + canChangeRole, ativa o botão. */
  onToggleRole?: (memberId: string, role: Member['role']) => Promise<void> | void;
  /** ID do membro cujo toggle de role está em loading. Desabilita só esse botão. */
  roleToggleLoading?: string | null;
}

// Mapeamento de toggle: admin ↔ member por escopo (customer e mjv).
const ROLE_TOGGLE: Record<Member['role'], Member['role']> = {
  'customer-admin': 'customer-member',
  'customer-member': 'customer-admin',
  'mjv-admin': 'mjv-member',
  'mjv-member': 'mjv-admin',
};

// Updater puro no escopo do módulo: aplica `patch` ao membro de `id` e devolve
// a lista nova. Curried pra ser passado direto a `setMembers` — evita abrir
// dois níveis extras de função aninhada dentro dos handlers de linha.
const patchMember = (id: string, patch: Partial<Member>) => (list: Member[]): Member[] =>
  list.map((mem) => (mem.id === id ? { ...mem, ...patch } : mem));

// Rebaixar e remover partilham o motivo; desativar tem o seu, porque no drill-in
// MJV o "único admin" é o singleton mjv-admin, não a gestão de uma organização.
const MOTIVO_SEM_ADMIN = 'a organização ficaria sem admin ativo';
const MOTIVO_UNICO_ADMIN = 'não é possível desativar o único admin';
// Quem pode passar por cima da trava (mjv-admin no drill-in, D1 de
// `mjv-admin-gerencia-membros-do-cliente`) é avisado antes, e não bloqueado.
const AVISO_SEM_ADMIN = 'O cliente ficará sem administrador ativo até que outro usuário seja promovido.';
// Consultor MJV: role e status são do usuário MJV, não da alocação (D4).
const AVISO_GLOBAL_MJV = 'A mudança vale para o acesso dele em todos os clientes, não só neste.';

/**
 * Item de menu desabilitado, com o motivo em tooltip.
 *
 * O wrapper `<span>` existe porque o item desabilitado do Radix tem
 * `pointer-events-none` e não dispara hover — sem ele, o tooltip que explica o
 * motivo nunca é alcançado. Sem `tabIndex`: dentro do menu o foco é roving
 * (setas) e Tab fecha o menu, então um tab stop aqui nunca seria alcançado.
 */
function ItemBloqueado({
  icon,
  label,
  reason,
  variant,
}: {
  icon: React.ReactNode;
  label: string;
  reason: string;
  variant?: 'destructive';
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="block">
          <DropdownMenuItem disabled variant={variant}>
            {icon}
            {label}
          </DropdownMenuItem>
        </span>
      </TooltipTrigger>
      <TooltipContent side="left">{reason}</TooltipContent>
    </Tooltip>
  );
}

// Pluralização PT-BR — Intl.PluralRules pra futuro multilanguage.
const PT_BR_PLURAL = new Intl.PluralRules("pt-BR");
const pluralizeUsuarios = (n: number) =>
  PT_BR_PLURAL.select(n) === "one" ? "usuário" : "usuários";

// Tom do badge de role: inativo neutraliza tudo; entre os ativos, admin vira
// warning (destaque) e o restante, success.
function roleTone(role: Member['role'], status: Member['status']): Tone {
  if (status === 'inactive') return 'neutral';
  if (isAdminRole(role)) return 'warning';
  return 'success';
}

// Coluna "último acesso": SÓ data. O estado do membro tem coluna própria desde
// 16/09/2026 — ver `renderStatus` abaixo.
//
// Até então esta função emitia dois badges no lugar da data, e o segundo era um
// badge "convite pendente" que NUNCA podia estar certo: desde a D-CLA-01 quem
// tem convite pendente não tem linha em `users`, e portanto não aparece nesta
// lista (ele vive na `PendingInvitationsSection`). Como o backend também
// devolvia `lastAccessAt: null` cravado, a organização inteira aparecia como
// "convite pendente".
//
// `formatLastAccess` já devolve "—" para valor ausente, então não há `if` aqui.
function renderLastAccess(m: Member) {
  return <span className="text-muted-foreground">{formatLastAccess(m.last_access_at)}</span>;
}

// Coluna "Status".
//
// Precedência: `inativo` primeiro, porque é o fato mais forte — e repare que a
// data dele CONTINUA visível na coluna ao lado, que era justamente o que o badge
// antigo apagava.
//
// `nunca acessou` é DERIVADO, não é status de banco: `User.status` só carrega
// 'active' e 'disabled' (o `pending` morreu na D-CLA-01, e `removed` já é
// filtrado da lista pelo backend). Convite pendente não aparece aqui por
// definição — quem tem convite pendente não é membro.
function renderStatus(m: Member) {
  if (m.status === 'inactive') return <Badge>inativo</Badge>;
  if (m.last_access_at == null) return <Badge variant="warning">nunca acessou</Badge>;
  return <Badge variant="success">ativo</Badge>;
}

export function MembersList({
  seatsLimit,
  seatsUsed,
  hideSeatsCap = false,
  inviteDisabledReason,
  seatsExhausted = false,
  welcomeEmailEnabled,
  onWelcomeEmailChange,
  source,
  actions,
  tenantId,
  toolsEnabled,
  members: membersProp,
  hideHeader = false,
  onInvite,
  onChangeRole,
  onRemove,
  onDeactivate,
  onReactivate,
  onFeatureFlagChange,
  onToggleRole,
  roleToggleLoading = null,
}: MembersListProps) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const navigate = useNavigate();
  // Tenants pra resolver nomes no summary da coluna "Clientes" (mjv ctx).
  const { tenants } = useTenants();
  // Data source: 'customer' → MOCK_MEMBERS; 'mjv-team' → MOCK_MJV_TEAM.
  // `membersProp` permite override (usado quando o componente é embedado e
  // recebe a lista pré-filtrada por contexto, ex: equipe MJV num tenant).
  // useEffect ressincroniza quando source ou membersProp muda.
  const resolveInitial = () =>
    membersProp ?? (source === 'mjv-team' ? mjvTeamAsMembers : MOCK_MEMBERS);
  const [members, setMembers] = useState<Member[]>(resolveInitial);
  useEffect(() => {
    setMembers(membersProp ?? (source === 'mjv-team' ? mjvTeamAsMembers : MOCK_MEMBERS));
  }, [source, membersProp]);
  const showActionsMenu =
    actions.canChangeRole || actions.canDeactivate || actions.canRemove;
  // Read-only: nenhuma ação de linha + nenhum convite → lista puramente
  // informativa. Esconde chevron + remove o bloco Convidar inteiro.
  // (mjv-member viewing customer team — sem drill-in nem ações.)
  const isReadOnly = !showActionsMenu && !actions.canInvite;
  const [inviteOpen, setInviteOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Overrides locais de scope (mjv_scope_tenants) editados pelo dropdown
  // inline. Não persistem cross-session — segue padrão dos demais mocks.
  const [tenantOverrides, setTenantOverrides] = useState<Record<string, string[]>>({});

  const getScope = (memberId: string): string[] => {
    if (memberId in tenantOverrides) return tenantOverrides[memberId];
    const mjvData = MOCK_MJV_TEAM.find((t) => t.id === memberId);
    return mjvData?.mjv_scope_tenants ?? [];
  };

  const toggleScopeTenant = (memberId: string, tenantId: string) => {
    setTenantOverrides((prev) => {
      const current = prev[memberId] ?? getScope(memberId);
      const next = current.includes(tenantId)
        ? current.filter((t) => t !== tenantId)
        : [...current, tenantId];
      return { ...prev, [memberId]: next };
    });
  };

  // Toggle "selecionar todos" — marca tudo se nem todos selecionados,
  // limpa se todos já estão selecionados.
  const toggleAllScope = (memberId: string, tenantIds: string[]) => {
    setTenantOverrides((prev) => {
      const current = prev[memberId] ?? getScope(memberId);
      const allSelected = tenantIds.length > 0 && tenantIds.every((id) => current.includes(id));
      return { ...prev, [memberId]: allSelected ? [] : tenantIds };
    });
  };

  // Quando o componente é embedado (membersProp setado) em source 'mjv-team',
  // a coluna deve mostrar Email — o tenant já é contexto da página, então
  // "Clientes" não faz sentido. Só o drill-in interno MJV mostra Clientes.
  const useEmailColumn = source !== 'mjv-team' || membersProp !== undefined;

  // Versão textual da coluna "Email/Clientes" — usada pra search (que
  // concatena via template string, então precisa de texto puro).
  const getEmailOrClientsText = (m: Member): string => {
    if (useEmailColumn) return m.email;
    if (m.role === 'mjv-admin') return 'todos';
    return summarizeScope(getScope(m.id), tenants, m.role);
  };

  // Em source 'mjv-team' (drill-in interno), a coluna "Email" vira "Clientes":
  //  - mjv-admin: "todos" (texto, sem dropdown — tem acesso por definição §5.1).
  //  - mjv-member: dropdown editável com scope de tenants.
  const renderEmailOrClients = (m: Member): React.ReactNode => {
    if (useEmailColumn) return m.email;
    if (m.role === 'mjv-admin') return 'todos';
    const isInactive = m.status === 'inactive';
    const scope = getScope(m.id);
    const summary = summarizeScope(scope, tenants, m.role);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={isInactive}>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isInactive}
            className="-mx-2 w-[160px] justify-between font-normal gap-1.5 text-muted-foreground hover:text-foreground"
            data-no-row-toggle
          >
            <span className="truncate min-w-0">{summary}</span>
            <ChevronDown className="size-3 shrink-0" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          size="xs"
          className="w-56"
          data-no-row-toggle
        >
          {tenants.length === 0 ? (
            <DropdownMenuItem disabled>Nenhum cliente cadastrado.</DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault();
                  toggleAllScope(m.id, tenants.map((t) => t.id));
                }}
                className="gap-2 font-medium"
              >
                <Checkbox
                  size="xs"
                  checked={tenants.every((t) => scope.includes(t.id))}
                  className="pointer-events-none"
                />
                <span className="flex-1 truncate">Selecionar todos</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <ScrollArea className="max-h-56">
                {tenants.map((t) => {
                  const checked = scope.includes(t.id);
                  return (
                    <DropdownMenuItem
                      key={t.id}
                      onSelect={(e) => {
                        e.preventDefault();
                        toggleScopeTenant(m.id, t.id);
                      }}
                      className="gap-2"
                    >
                      <Checkbox
                        size="xs"
                        checked={checked}
                        className="pointer-events-none"
                      />
                      <span className="flex-1 truncate">{t.name}</span>
                    </DropdownMenuItem>
                  );
                })}
              </ScrollArea>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };
  const adminCount = members.filter((m) => isAdminRole(m.role)).length;
  const memberCount = members.length - adminCount;
  const totalUsed = seatsUsed ?? members.length;
  // ⚠️ `seatsLimit ?? DEFAULT` sozinho NÃO distingue os dois casos: `null` (plano
  // sem teto) e `undefined` (não informado) cairiam os dois no default. O teste
  // explícito vem primeiro justamente para o "sem teto" não virar um número.
  const semTetoDeAssentos = seatsLimit === null;
  const totalSeats = seatsLimit ?? DEFAULT_SEATS_LIMIT;
  // Sem teto usa o MESMO caminho de "cap oculto" que os pseudo-tenants internos
  // já usavam: o modal trata `hideSeatsCap` como `Infinity` assentos livres.
  // Reusar evita um segundo conceito de "ilimitado" dentro do mesmo componente.
  const semCapDeConvite = hideSeatsCap || semTetoDeAssentos;
  const rotuloAssentosUsados = totalUsed === 1 ? '1 assento usado' : `${totalUsed} assentos usados`;

  // Search filtra por nome, email e (em source 'mjv-team') pelo resumo de clientes.
  // A ordem alfabética pelo nome é aplicada na exibição, não no estado: as fontes
  // (overview, cliente, equipe MJV) chegam em ordens diferentes e as atualizações
  // otimistas mexem em `members` — ordenar aqui mantém a lista estável em todos os casos.
  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const visiveis = q
      ? members.filter((m) => {
          const haystack = `${m.full_name} ${getEmailOrClientsText(m)}`.toLowerCase();
          return haystack.includes(q);
        })
      : members;
    return [...visiveis].sort((a, b) =>
      (a.full_name ?? '').localeCompare(b.full_name ?? '', 'pt-BR', { sensitivity: 'base', numeric: true }),
    );
  }, [members, search, source, tenants, tenantOverrides, useEmailColumn]);
  // Acima de 8 nomes, lista vira scrollable (mantém viewport contido).
  const needsScroll = filteredMembers.length > 8;

  const handleSetRole = (id: string, role: Member['role']) => {
    // Atualização otimista; persiste no backend quando onChangeRole existe.
    // Em erro, reverte ao estado anterior (o toast vem do hook).
    const prevMembers = members;
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, role } : m)));
    if (onChangeRole) {
      void onChangeRole(id, role).catch(() => setMembers(prevMembers));
    }
  };

  const handleRemove = async (id: string, avisarSemAdmin = false) => {
    const target = members.find((m) => m.id === id);
    const base = target
      ? `${target.full_name} perderá o acesso e precisará de um novo convite. Esta ação não pode ser desfeita.`
      : "O membro perderá o acesso e precisará de um novo convite. Esta ação não pode ser desfeita.";
    // Consultor MJV: "remover" desfaz só a alocação a este cliente (D4).
    const ok = await confirm(
      target?.mjv_user_id
        ? {
            title: "Remover do cliente?",
            description: `${target.full_name} deixa de ter acesso a este cliente. Continua ativo nos demais e pode ser alocado de novo.`,
            confirmLabel: "Remover do cliente",
            tone: "destructive",
          }
        : {
            title: "Remover membro?",
            description: avisarSemAdmin ? `${base} ${AVISO_SEM_ADMIN}` : base,
            confirmLabel: "Remover",
            tone: "destructive",
          },
    );
    if (!ok) return;
    // Remoção otimista; persiste (soft delete) quando onRemove existe.
    // Em erro, restaura a lista anterior (o toast vem do hook).
    const prevMembers = members;
    setMembers((prev) => prev.filter((m) => m.id !== id));
    if (onRemove) {
      void onRemove(id).catch(() => setMembers(prevMembers));
    }
  };

  const handleToggleStatus = (id: string) => {
    const target = members.find((m) => m.id === id);
    if (!target) return;
    const isDeactivating = target.status === 'active';
    // Atualização otimista; persiste (disable/enable) quando os callbacks
    // existem. Em erro, reverte ao estado anterior (o toast vem do hook).
    const prevMembers = members;
    setMembers((prev) =>
      prev.map((m) =>
        m.id === id
          ? { ...m, status: m.status === 'active' ? 'inactive' : 'active' }
          : m,
      ),
    );
    const persist = isDeactivating ? onDeactivate : onReactivate;
    if (persist) {
      void persist(id).catch(() => setMembers(prevMembers));
    }
    if (isDeactivating) {
      toast(`${target.full_name} foi desativado`, {
        action: {
          label: 'desfazer',
          onClick: () => handleToggleStatus(id),
        },
      });
    } else {
      // Reativação dispara e-mail de sistema (permissions.account.reactivated[.mjv_member]).
      // Desativação é silenciosa — só o toast acima.
      toast.success(`${target.full_name} foi reativado`, {
        description: 'Um e-mail confirmando o acesso foi enviado.',
      });
    }
  };

  const handleBulkInvite = async (invites: InviteEntry[]) => {
    // ⚠️ O fallback `@mock` que existia aqui FOI REMOVIDO (NFR-CLA-007), e sem
    // substituto. Ele inseria membros inventados na lista com `status: 'active'`
    // e id derivado de `Date.now()` — pessoas que nunca foram convidadas,
    // indistinguíveis das reais até o próximo refresh. Desde que o convite virou
    // link de aceite, ninguém nasce ativo no ato do convite, então o estado que
    // aquele fallback desenhava não existe mais em lugar nenhum.
    //
    // Medido em 11/09/2026: nenhuma tela chegava a exercitá-lo. Toda tela com
    // `canInvite: true` também passa `onInvite` — `ClienteMembersDrillIn` só é
    // montada com os variants `commercial` e `mjv-member` (ambos
    // `source: 'customer'`), e o `operational`, que não passa `onInvite`, entra
    // por `InternalMembersDrillIn`, que usa `hideHeader` e nem renderiza o
    // botão. O `throw` abaixo é para o dia em que isso mudar: falha visível no
    // modal, em vez de sucesso silencioso.
    if (!onInvite) {
      throw new Error('MembersList: convite habilitado sem onInvite');
    }
    // `role` chega ao backend. Antes morria aqui — o modal já a coletava e o
    // `handleBulkInvite` montava `{ name, email }`, então escolher "Admin" no
    // modal criava um user.
    await onInvite(invites.map((inv) => ({ email: inv.email, role: inv.role })));
    // Membros virão do refresh do hook — não atualiza local state
  };

  // Tones (admin=warning, user=success, inativo=neutral) saem de @/lib/tone-class.
  // Apenas o ícone — texto da role é informação redundante na linha (o
  // contexto da coluna "Role" já indica o que é).
  const renderRoleBadge = (
    role: Member['role'],
    status: Member['status'] = 'active',
    onToggle?: () => void,
    isLoading?: boolean,
  ) => {
    const tone = roleTone(role, status);
    const label = status === 'inactive' ? `${ROLE_LABEL[role]} (inativo)` : ROLE_LABEL[role];
    const icon = isAdminRole(role) ? <Crown className="size-3.5" /> : <User className="size-3.5" />;
    const cls = `inline-flex items-center justify-center size-5 rounded transition-colors ${toneSurface[tone]} ${toneSurfaceHover[tone]}`;
    if (onToggle) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={onToggle}
              disabled={isLoading}
              aria-label={label}
              data-no-row-toggle
              className={cls}
            >
              {icon}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{label}</TooltipContent>
        </Tooltip>
      );
    }
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cls} aria-label={label}>
            {icon}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
    );
  };

  const handleToggleRole = (id: string, role: Member['role']) => {
    handleSetRole(id, ROLE_TOGGLE[role]);
  };

  // Rebaixar ou desativar o único admin ativo: só quem tem
  // `canOverrideLastAdmin` chega aqui, e só depois de confirmar.
  const confirmarSemAdmin = (acao: string, member: Member) =>
    confirm({
      title: `${acao} o único admin?`,
      description: `${member.full_name} é o único administrador ativo do cliente. ${AVISO_SEM_ADMIN}`,
      confirmLabel: acao,
      tone: "destructive",
    });

  // Consultor MJV: alterar role e desativar atingem o usuário MJV inteiro.
  const confirmarGlobalMjv = (acao: string, member: Member) =>
    confirm({
      title: `${acao} ${member.full_name}?`,
      description: AVISO_GLOBAL_MJV,
      confirmLabel: acao,
      tone: "destructive",
    });

  // Action menu inline: aparece só no hover (group-hover) ou quando o
  // dropdown está aberto. Toggle de role só pra rows ativas (inativos não
  // reconfiguram role). Desativar fica disabled pro último admin do escopo
  // (memory project_mjv_admin_singleton: mjv-admin é sempre o último). Pra
  // self, mostra só "Editar perfil" (sem destrutivas). Quando todas as
  // actions são false, retorna null (menu não aparece).
  const renderRowActions = (member: Member, isSelf: boolean) => {
    if (!showActionsMenu) return null;
    // Consultor MJV alocado no cliente (linha vinda do overview): o `id` dele é
    // o da atribuição. Só o mjv-admin age sobre ele (`canManageMjvConsultants`,
    // D4 de `mjv-admin-gerencia-membros-do-cliente`) — e quem despacha para as
    // rotas MJV é o dono da lista; para os demais o menu não existe (antes
    // aparecia e cada clique terminava em MEMBER_NOT_FOUND).
    const isConsultor = !!member.mjv_user_id;
    if (isConsultor && !actions.canManageMjvConsultants) return null;
    const isInactive = member.status === 'inactive';
    // Rebaixar, desativar ou remover o único admin ativo deixa o escopo sem
    // gestão. O backend recusa (409 LAST_ACTIVE_ADMIN em role e remoção) para
    // o customer-admin; aqui a ação já aparece indisponível, com o motivo antes
    // do clique — conveniência, nunca a única barreira (NFR-OAM-003).
    // O mjv-admin no drill-in do cliente passa por cima (D1): a ação fica
    // disponível e pede confirmação. Só vale para customer-admin — o singleton
    // mjv-admin da equipe interna continua travado.
    // A trava de último admin é da organização; o consultor não faz parte dela
    // (o backend aplica LAST_MJV_ADMIN na role dele).
    const unicoAdmin = !isConsultor && isLastActiveAdmin(member, members);
    const semAdminComConfirmacao =
      unicoAdmin && !!actions.canOverrideLastAdmin && member.role === 'customer-admin';
    const ultimoAdminAtivo = unicoAdmin && !semAdminComConfirmacao;
    // Inativo → reativar; último admin ativo → desabilitado com tooltip; senão,
    // desativar normal. A ordem é a mesma da cadeia que existia aqui.
    const renderStatusItem = () => {
      if (isInactive) {
        return (
          <DropdownMenuItem onClick={() => handleToggleStatus(member.id)}>
            <RotateCcw className="mr-2 size-3.5" />
            Reativar usuário
          </DropdownMenuItem>
        );
      }
      if (ultimoAdminAtivo) {
        return (
          <ItemBloqueado
            icon={<Ban className="mr-2 size-3.5" />}
            label="Desativar usuário"
            reason={MOTIVO_UNICO_ADMIN}
          />
        );
      }
      return (
        <DropdownMenuItem
          onClick={() => {
            if (isConsultor) {
              void confirmarGlobalMjv("Desativar", member).then(
                (ok) => ok && handleToggleStatus(member.id),
              );
              return;
            }
            if (!semAdminComConfirmacao) return handleToggleStatus(member.id);
            void confirmarSemAdmin("Desativar", member).then(
              (ok) => ok && handleToggleStatus(member.id),
            );
          }}
        >
          <Ban className="mr-2 size-3.5" />
          Desativar usuário
        </DropdownMenuItem>
      );
    };
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Mais ações"
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 transition-opacity"
            data-no-row-toggle
          >
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" size="xs" data-no-row-toggle>
          {isSelf ? (
            <DropdownMenuItem onClick={() => navigate('/settings?tab=profile')}>
              <Pencil className="mr-2 size-3.5" />
              Editar perfil
            </DropdownMenuItem>
          ) : (
            <>
              {!isInactive && actions.canChangeRole && (
                ultimoAdminAtivo ? (
                  <ItemBloqueado
                    icon={<RefreshCw className="mr-2 size-3.5" />}
                    label="Alterar role"
                    reason={MOTIVO_SEM_ADMIN}
                  />
                ) : (
                  <DropdownMenuItem
                    onClick={() => {
                      const confirmar = isConsultor
                        ? confirmarGlobalMjv("Alterar role de", member)
                        : semAdminComConfirmacao
                          ? confirmarSemAdmin("Rebaixar", member)
                          : null;
                      if (!confirmar) return handleToggleRole(member.id, member.role);
                      void confirmar.then(
                        (ok) => ok && handleToggleRole(member.id, member.role),
                      );
                    }}
                  >
                    <RefreshCw className="mr-2 size-3.5" />
                    Alterar role
                  </DropdownMenuItem>
                )
              )}
              {actions.canDeactivate && renderStatusItem()}
              {actions.canRemove && (
                <>
                  <DropdownMenuSeparator />
                  {ultimoAdminAtivo ? (
                    <ItemBloqueado
                      icon={<Trash2 className="mr-2 size-3.5" />}
                      label="Remover"
                      reason={MOTIVO_SEM_ADMIN}
                      variant="destructive"
                    />
                  ) : (
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => handleRemove(member.id, semAdminComConfirmacao)}
                    >
                      <Trash2 className="mr-2 size-3.5" />
                      {isConsultor ? "Remover do cliente" : "Remover"}
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const getMemberAvatar = (m: Member) => {
    const seed = encodeURIComponent(m.full_name);
    return m.avatar_url || `https://api.dicebear.com/9.x/open-peeps/svg?seed=${seed}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`;
  };

  // Accordion content per §3.4 do design doc. Ordem visual:
  //   1. Permissões principais (FeatureToggleMatrix / TenantAssignmentsPanel) — em destaque, sempre abertas
  //   2. Sections secundárias (Espaços, Histórico) em accordion ghost-xs colapsadas
  //
  // Todos os roles dentro do mesmo contexto veem os mesmos campos —
  // admin/member diferem só pelos valores default dos toggles (admin tem
  // acesso a tudo; member pode ter revokes). Decisão de produto sobre §3.4
  // do design doc, que originalmente fazia admin read-only.
  const renderMemberDetail = (m: Member, src: MembersSource) => {
    const mjvData =
      src === 'mjv-team' ? MOCK_MJV_TEAM.find((t) => t.id === m.id) : null;

    // customer-admin não enxerga histórico de permissões — escopo de
    // auditoria fica restrito a mjv-* (US-006 RN-002/RN-004).
    const showAudit = user?.appRole !== 'customer-admin';

    // Trigger ghost compacto (xs): py-1.5 + text-xs no override do default py-4/text-sm do componente.
    const triggerCls = 'py-1.5 text-xs font-medium';

    return (
      <div className="flex flex-col gap-3">
        {(src === 'customer' || (src === 'mjv-team' && !!onFeatureFlagChange)) && (
          <FeatureToggleMatrix
            member={m}
            featureFlags={m.feature_flags}
            toolsEnabled={toolsEnabled}
            viewerContext="customer"
            onFeatureFlagChange={(newFlags) => {
              const prevMembers = members;
              setMembers(patchMember(m.id, { feature_flags: newFlags }));
              if (onFeatureFlagChange) {
                void onFeatureFlagChange(m.id, newFlags).catch(() => setMembers(prevMembers));
              }
            }}
          />
        )}
        {mjvData && <TenantAssignmentsPanel member={mjvData} toolsEnabled={toolsEnabled} />}

        {showAudit && (
          <Accordion type="multiple" defaultValue={[]} className="flex flex-col">
            <AccordionItem value="audit">
              <AccordionTrigger
                variant="ghost"
                chevronPosition="left"
                className={triggerCls}
                data-no-row-toggle
              >
                Histórico de permissões
              </AccordionTrigger>
              <AccordionContent>
                <MemberAuditPanel member={m} />
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Header — wraps em <sm pra evitar overflow */}
      {!hideHeader && (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[180px] max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar usuário..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-transparent h-8"
              aria-label="Buscar usuário"
            />
          </div>
          <span className="text-sm text-muted-foreground">
            {members.length} {pluralizeUsuarios(members.length)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="group flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted">
                <span className={`flex items-center justify-center size-5 rounded transition-colors ${toneSurface.warning} ${toneSurfaceGroupHover.warning}`}>
                  <Crown className="size-3.5" />
                </span>
                <span>{adminCount}</span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom">{adminCount === 1 ? "1 admin" : `${adminCount} admins`}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="group flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted">
                <span className={`flex items-center justify-center size-5 rounded transition-colors ${toneSurface.success} ${toneSurfaceGroupHover.success}`}>
                  <User className="size-3.5" />
                </span>
                <span>{memberCount}</span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom">{memberCount === 1 ? "1 user" : `${memberCount} users`}</TooltipContent>
          </Tooltip>
          {!hideSeatsCap && (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted">
                  {/* Sem teto não tem denominador para mostrar. Exibir "1/10" com
                      um 10 inventado — ou "1/0" — descreve um limite que não
                      existe, e foi assim que o convite acabou bloqueado. */}
                  <span className="text-muted-foreground">
                    {semTetoDeAssentos ? rotuloAssentosUsados : `${totalUsed}/${totalSeats}`}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {semTetoDeAssentos
                  ? `${rotuloAssentosUsados}. O plano não limita assentos.`
                  : `${totalUsed} de ${totalSeats} assentos usados`}
              </TooltipContent>
            </Tooltip>
          )}
          {actions.canInvite && (
            // Precedência: pausado ganha de assentos esgotados. Uma organização
            // pausada não convida nem com assento sobrando, e mandá-la contratar
            // mais assentos seria conselho inútil.
            (inviteDisabledReason ?? (seatsExhausted ? SEM_ASSENTOS_TOOLTIP : undefined)) ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* aria-disabled (e não `disabled`) porque `<button disabled>`
                      não recebe foco nem hover — e sem isso o tooltip que
                      explica o motivo nunca é alcançado. */}
                  <Button size="xs" aria-disabled>
                    Convidar
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {inviteDisabledReason ?? SEM_ASSENTOS_TOOLTIP}
                </TooltipContent>
              </Tooltip>
            ) : (
              <Button size="xs" onClick={() => setInviteOpen(true)}>
                Convidar
              </Button>
            )
          )}
        </div>
      </div>
      )}

      {/* Mobile: card list — Desktop: table. Breakpoint md (768px) */}
      <ul className={`md:hidden flex flex-col gap-2 ${needsScroll ? "max-h-[480px] overflow-y-auto" : ""}`}>
        {filteredMembers.length === 0 && (
          <li className="px-3 py-6 text-center text-muted-foreground">
            {search.trim() ? `Nenhum usuário encontrado para "${search}".` : 'Nenhum usuário encontrado.'}
          </li>
        )}
        {filteredMembers.map((m) => {
          const initials = m.full_name.substring(0, 2).toUpperCase();
          const isSelf = m.email === user?.email;
          return (
            <Card
              key={m.id}
              asChild
              className={`group flex-row items-center gap-3 rounded-lg p-3 hover:bg-accent/10 transition-colors ${m.status === 'inactive' ? 'bg-muted/40 opacity-60' : ''}`}
            >
              <li>
                <Avatar className="size-9 shrink-0">
                  <AvatarImage src={getMemberAvatar(m)} alt={m.full_name} className="object-cover" />
                  <AvatarFallback className="text-xs">{initials}</AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground truncate">{m.full_name}</span>
                  <span className="text-xs text-muted-foreground truncate">{renderEmailOrClients(m)}</span>
                  {/* Só `nunca acessou` entra aqui. `inativo` já é dito pelo
                      badge de role (que vira "user (inativo)") e `ativo` seria
                      ruído — o card sem aviso já é o caso normal. */}
                  <div className="mt-1 flex items-center gap-1.5">
                    {renderRoleBadge(m.role, m.status)}
                    {m.status !== 'inactive' && m.last_access_at == null && (
                      <Badge variant="warning">nunca acessou</Badge>
                    )}
                  </div>
                </div>
                <div className="shrink-0">{renderRowActions(m, isSelf)}</div>
              </li>
            </Card>
          );
        })}
      </ul>

      <div className={`hidden md:block border border-border rounded-lg overflow-hidden ${needsScroll ? "max-h-[400px] overflow-y-auto" : ""}`}>
        <TableList columnCount={showActionsMenu ? 6 : 5} expandable={!isReadOnly}>
          <thead className={needsScroll ? "sticky top-0 z-10 bg-muted/30 backdrop-blur" : undefined}>
            <tr className="border-b border-border bg-muted/30 text-xs">
              {/* Header vazio da coluna do chevron. Sem `aria-hidden`: esconder
                  uma célula de cabeçalho quebra a contagem de colunas anunciada
                  pelo leitor de tela (o <th> da coluna de ações, logo abaixo,
                  já segue essa convenção). */}
              {!isReadOnly && <th className="w-8 px-2 py-2" />}
              <th className="text-left font-medium text-muted-foreground px-3 py-2">Nome</th>
              <th className={`text-left font-medium text-muted-foreground px-3 py-2 ${useEmailColumn ? '' : 'w-[180px]'}`}>
                {useEmailColumn ? 'Email' : 'Clientes'}
              </th>
              <th className="w-36 text-left font-medium text-muted-foreground px-3 py-2">Último acesso</th>
              <th className="w-28 text-left font-medium text-muted-foreground px-3 py-2">Status</th>
              <th className="w-12 text-right font-medium text-muted-foreground px-3 py-2">Role</th>
              {showActionsMenu && <th className="w-10 px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {filteredMembers.length === 0 && (
              <tr>
                <td
                  colSpan={(!isReadOnly ? 1 : 0) + 5 + (showActionsMenu ? 1 : 0)}
                  className="px-3 py-6 text-center text-muted-foreground"
                >
                  {search.trim() ? `Nenhum usuário encontrado para "${search}".` : 'Nenhum usuário encontrado.'}
                </td>
              </tr>
            )}
            {filteredMembers.map((m) => {
              const initials = m.full_name.substring(0, 2).toUpperCase();
              const isSelf = m.email === user?.email;

              return (
                <TableListRow
                  key={m.id}
                  value={m.id}
                  detail={renderMemberDetail(m, source)}
                  disabled={m.status === 'inactive'}
                  className={`group ${m.status === 'inactive' ? 'bg-muted/40 opacity-60' : 'bg-card'}`}
                >
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Avatar className="size-6">
                        <AvatarImage src={getMemberAvatar(m)} alt={m.full_name} className="object-cover" />
                        <AvatarFallback className="text-xs">{initials}</AvatarFallback>
                      </Avatar>
                      <span className="font-medium">{m.full_name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-xs font-normal text-muted-foreground">{renderEmailOrClients(m)}</td>
                  <td className="px-3 py-2 text-xs">{renderLastAccess(m)}</td>
                  <td className="px-3 py-2">{renderStatus(m)}</td>
                  <td className="px-3 py-2 text-right">{renderRoleBadge(
                    m.role,
                    m.status,
                    actions.canChangeRole && onToggleRole
                      ? async () => {
                          const nextRole = ROLE_TOGGLE[m.role];
                          try {
                            await (onToggleRole(m.id, m.role) as Promise<void>);
                            setMembers(patchMember(m.id, { role: nextRole }));
                          } catch {
                            // falha tratada pelo callback (toast); não atualiza estado
                          }
                        }
                      : undefined,
                    roleToggleLoading === m.id,
                  )}</td>
                  {showActionsMenu && (
                    <td className="px-3 py-2">{renderRowActions(m, isSelf)}</td>
                  )}
                </TableListRow>
              );
            })}
          </tbody>
        </TableList>
      </div>

      <BulkInviteMembersModal
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        seatsLimit={totalSeats}
        seatsUsed={totalUsed}
        // ⚠️ `semCapDeConvite`, não `hideSeatsCap`. Era AQUI que o convite
        // morria: com plano sem teto o `seatsLimit` chegava como `0`, o modal
        // calculava `max(0, 0 - usados) = 0` assentos livres e abria já em
        // "Limite de assentos atingido" — sem que o tooltip da lista sequer
        // acusasse, porque `seatsExhausted` também era falso.
        hideSeatsCap={semCapDeConvite}
        onInvite={handleBulkInvite}
        welcomeEmailEnabled={welcomeEmailEnabled}
        onWelcomeEmailChange={onWelcomeEmailChange}
      />
    </div>
  );
}
