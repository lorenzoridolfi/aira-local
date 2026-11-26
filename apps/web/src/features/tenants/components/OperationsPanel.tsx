import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Info, Loader2, ShieldAlert } from 'lucide-react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@aira/ui/components/accordion';
import { Badge } from '@aira/ui/components/badge';
import { ItemList, ItemRow, ItemRowDetail } from '@aira/ui/components/item-list';
import {
  MOCK_INVOICES,
  MOCK_USAGE_ROWS,
  type AuditEvent,
  type UsageRow,
} from '@/mocks/tenant-detail-mock-data';
import { useInternalUsage } from '@/features/admin/hooks/use-internal-usage';
import { useCustomerUsageHistory } from '@/features/admin/hooks/use-customer-usage-history';
import { useInternalAuditPaginated } from '@/features/admin/hooks/use-internal-audit';
import { useCustomerAuditEventsPaginated } from '@/features/admin/hooks/use-customer-audit';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const NUM = new Intl.NumberFormat('pt-BR');
const DATE = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });
const DATETIME = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function SectionAccordion({
  value,
  title,
  subtitle,
  children,
  disabled,
}: {
  value: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  /* Subtitle inline (baseline-aligned ao título, não como segunda linha) —
     mantemos o layout passando children custom em vez do slot subtitle do DS,
     que renderiza vertical (flex-col). variant='card' do Item entrega o
     card visual + bg-card. */
  return (
    <AccordionItem value={value} variant="card" disabled={disabled}>
      <AccordionTrigger>
        <div className="flex items-baseline justify-between gap-3 flex-1 mr-2">
          <span className="text-sm font-semibold">{title}</span>
          {subtitle && (
            <span className="text-[10px] font-normal text-muted-foreground/70 shrink-0">
              {subtitle}
            </span>
          )}
        </div>
      </AccordionTrigger>
      <AccordionContent className="!p-0">{children}</AccordionContent>
    </AccordionItem>
  );
}

/* ── Consumo ──────────────────────────────────────────── */

// Mensagem ocupando a largura da tabela (loading/erro/vazio). Mantém o
// header visível pra a seção não "pular" entre estados.
function UsageMessageRow({ children }: { children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

// Presentacional: recebe as linhas já no shape da UI (UsageRow) e os estados de
// carregamento/erro. Os totais (tfoot) são calculados aqui a partir das linhas —
// só aparecem quando há dado. Compartilhado pelos dois containers (interno via
// API, cliente via mock).
function UsageSectionView({
  rows,
  loading,
  error,
  sample,
}: {
  rows: UsageRow[];
  loading?: boolean;
  error?: string | null;
  /** As linhas são exemplo, não consumo real — o subtítulo diz isso na tela. */
  sample?: boolean;
}) {
  const totalTokens = rows.reduce((s, r) => s + r.tokens, 0);
  const totalCost = rows.reduce((s, r) => s + r.cost_brl, 0);
  const totalPersonas = rows.reduce((s, r) => s + r.personas, 0);
  const totalInterviews = rows.reduce((s, r) => s + r.interviews, 0);

  const hasRows = rows.length > 0;

  return (
    <SectionAccordion
      value="consumo"
      title="Consumo"
      subtitle={sample ? "Últimos 6 meses · dados de exemplo" : "Últimos 6 meses"}
    >
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/30 text-xs">
            <th className="text-left font-medium text-muted-foreground px-3 py-2">Mês</th>
            <th className="text-right font-medium text-muted-foreground px-3 py-2">Tokens</th>
            <th className="text-right font-medium text-muted-foreground px-3 py-2">Custo</th>
            <th className="text-right font-medium text-muted-foreground px-3 py-2">Personas</th>
            <th className="text-right font-medium text-muted-foreground px-3 py-2">Entrevistas</th>
          </tr>
        </thead>
        <tbody>
          {loading && !hasRows && <UsageMessageRow>Carregando consumo…</UsageMessageRow>}
          {!loading && error && (
            <UsageMessageRow>Não foi possível carregar o consumo.</UsageMessageRow>
          )}
          {!loading && !error && !hasRows && (
            <UsageMessageRow>Sem consumo nos últimos 6 meses.</UsageMessageRow>
          )}
          {rows.map((r) => (
            <tr key={r.month} className="border-b border-border last:border-0">
              <td className="px-3 py-2">{r.month}</td>
              <td className="px-3 py-2 text-right tabular-nums">{NUM.format(r.tokens)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{BRL.format(r.cost_brl)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{r.personas}</td>
              <td className="px-3 py-2 text-right tabular-nums">{r.interviews}</td>
            </tr>
          ))}
        </tbody>
        {hasRows && (
          <tfoot>
            <tr className="bg-muted/20 font-medium text-xs">
              <td className="px-3 py-2 text-muted-foreground">Total</td>
              <td className="px-3 py-2 text-right tabular-nums">{NUM.format(totalTokens)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{BRL.format(totalCost)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{totalPersonas}</td>
              <td className="px-3 py-2 text-right tabular-nums">{totalInterviews}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </SectionAccordion>
  );
}

/**
 * Consumo interno MJV (tela Internos): busca o endpoint real e, quando ele não
 * responde, cai no exemplo em vez de mostrar uma seção só com o aviso de erro.
 *
 * A rota `GET /app/admin/internals/usage` ainda não existe no gateway (404), e
 * o que se via era um cabeçalho de tabela com "Não foi possível carregar o
 * consumo" embaixo — a seção não mostrava o que ela é. Com o exemplo o layout
 * se apresenta inteiro.
 *
 * ⚠ O subtítulo DIZ "dados de exemplo" enquanto o fallback está no ar. Números
 * de consumo e de custo em painel de admin não podem passar por reais sem
 * aviso: alguém decide contrato olhando para eles. Quando a rota existir, o
 * fallback some sozinho — ele só entra no erro.
 */
function UsageSectionInternal() {
  const { data, loading, error } = useInternalUsage().useData();
  const semRota = Boolean(error) && !loading;
  return (
    <UsageSectionView
      rows={semRota ? MOCK_USAGE_ROWS : (data ?? [])}
      loading={loading}
      error={semRota ? null : error}
      sample={semRota}
    />
  );
}

/**
 * Consumo de um CLIENTE (drill-in `/settings/tenant/:id`): consumo real dele.
 * Sem fallback de exemplo — aqui o erro aparece como erro. Antes o drill-in do
 * cliente reaproveitava a seção da tela Internos e mostrava o consumo da MJV
 * (ou o exemplo), nunca o do cliente aberto.
 */
function UsageSectionCustomer({ tenantId }: { tenantId: string }) {
  const { data, loading, error } = useCustomerUsageHistory(tenantId).useData();
  return <UsageSectionView rows={data ?? []} loading={loading} error={error} />;
}

/* ── Cobrança ─────────────────────────────────────────── */

function invoiceBadge(status: 'paga' | 'pendente' | 'atrasada') {
  if (status === 'paga') return <Badge variant="success">{status}</Badge>;
  if (status === 'pendente') return <Badge variant="warning">{status}</Badge>;
  return <Badge variant="error">{status}</Badge>;
}

function BillingSection() {
  const overdue = MOCK_INVOICES.filter((i) => i.status === 'atrasada').length;
  const pluralFaturas = overdue > 1 ? 's' : '';
  const subtitle =
    overdue > 0 ? `${overdue} fatura${pluralFaturas} em atraso` : 'Sem atrasos';

  // MVP: drill-in de Cobrança ainda não está implementado — accordion fica
  // disabled (trigger não abre, item visualmente dimmed via DS).
  return (
    <SectionAccordion value="cobranca" title="Cobrança" subtitle={subtitle} disabled>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/30 text-xs">
            <th className="text-left font-medium text-muted-foreground px-3 py-2">Fatura</th>
            <th className="text-left font-medium text-muted-foreground px-3 py-2">Período</th>
            <th className="text-right font-medium text-muted-foreground px-3 py-2">Valor</th>
            <th className="text-left font-medium text-muted-foreground px-3 py-2">Vencimento</th>
            <th className="text-left font-medium text-muted-foreground px-3 py-2">Status</th>
          </tr>
        </thead>
        <tbody>
          {MOCK_INVOICES.map((inv) => (
            <tr key={inv.id} className="border-b border-border last:border-0">
              <td className="px-3 py-2 font-mono text-xs">{inv.id}</td>
              <td className="px-3 py-2">{inv.period}</td>
              <td className="px-3 py-2 text-right tabular-nums">{BRL.format(inv.amount_brl)}</td>
              <td className="px-3 py-2 text-muted-foreground">
                {DATE.format(new Date(inv.due_date))}
              </td>
              <td className="px-3 py-2">{invoiceBadge(inv.status)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionAccordion>
  );
}

/* ── Equipe MJV nesse cliente ─────────────────────────── */

// Só a moldura: quem monta a lista é o drill-in do cliente, que separa os
// usuários `@mjv` dos do cliente a partir da MESMA fonte (o overview) e entrega
// as mesmas ações da lista de cima. Buscar `/mjv-members` aqui mostrava só os
// consultores alocados e deixava de fora os `@mjv` cadastrados no próprio tenant.
function MjvTeamSection({ count, children }: { count: number; children: React.ReactNode }) {
  if (count === 0) return null;

  return (
    <SectionAccordion
      value="mjv-team"
      title="Equipe MJV nesse cliente"
      subtitle={String(count)}
    >
      <div className="p-3">{children}</div>
    </SectionAccordion>
  );
}

/* ── Auditoria ────────────────────────────────────────── */

function auditIcon(severity: AuditEvent['severity']) {
  // Mantém ícones distintos pra sinalizar tipo de evento, mas todos em cinza:
  // a tonalização vem do contexto/texto, não da cor. Cor entra só em badges.
  const cls = 'size-4 shrink-0 text-muted-foreground';
  if (severity === 'critical') return <ShieldAlert className={cls} />;
  if (severity === 'warning') return <AlertTriangle className={cls} />;
  return <Info className={cls} />;
}

// Auditoria interna MJV (tela Internos): paginada com infinite scroll.
// `open` é controlado pelo Accordion pai via onValueChange em OperationsPanel.
function AuditSectionInternal({ open }: { open: boolean }) {
  const { items, loading, error, hasMore, loadMore } = useInternalAuditPaginated(open);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) loadMore(); },
      { threshold: 0.1 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  return (
    <SectionAccordion value="auditoria" title="Auditoria" subtitle="Eventos sensíveis">
      {loading && items.length === 0 && (
        <p className="px-3 py-2 text-sm text-muted-foreground">Carregando…</p>
      )}
      {error && (
        <p className="px-3 py-2 text-sm text-destructive">Erro ao carregar auditoria.</p>
      )}
      {!loading && !error && items.length === 0 && (
        <p className="px-3 py-6 text-center text-xs text-muted-foreground">
          Nenhum evento de auditoria registrado.
        </p>
      )}
      {items.length > 0 && (
        <>
          <ItemList type="multiple">
            {items.map((e) => (
              <ItemRow
                key={e.id}
                value={e.id}
                icon={auditIcon(e.severity)}
                title={e.event}
                meta={DATETIME.format(new Date(e.timestamp))}
                subtitle={
                  <>
                    {e.actor}
                    {e.actorRole && <> · <span className="font-mono">{e.actorRole}</span></>}
                    {e.detail && <> · {e.detail}</>}
                  </>
                }
              >
                <ItemRowDetail>
                  {`event:     ${e.event}
severity:  ${e.severity}
actor:     ${e.actor}${e.actorRole ? ` (${e.actorRole})` : ''}
timestamp: ${DATETIME.format(new Date(e.timestamp))}${e.detail ? `\ndetail:    ${e.detail}` : ''}
event_id:  ${e.id}`}
                </ItemRowDetail>
              </ItemRow>
            ))}
          </ItemList>
          {/* Sentinel para IntersectionObserver; spinner enquanto carrega mais */}
          <div ref={sentinelRef} className="flex justify-center py-2">
            {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          </div>
        </>
      )}
    </SectionAccordion>
  );
}

function AuditSection({ tenantId, open }: { tenantId: string; open: boolean }) {
  const { items, loading, error, hasMore, loadMore } = useCustomerAuditEventsPaginated(
    tenantId,
    open,
  );

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) loadMore(); },
      { threshold: 0.1 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  return (
    <>
      <AuditSectionView events={items} loading={loading} error={error} />
      <div ref={sentinelRef} className="flex justify-center py-2">
        {loading && items.length > 0 && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>
    </>
  );
}

function AuditSectionView({
  events,
  loading,
  error,
}: {
  events: AuditEvent[];
  loading?: boolean;
  error?: string | null;
}) {
  return (
    <SectionAccordion value="auditoria" title="Auditoria" subtitle="Eventos sensíveis">
      {loading && (
        <p className="px-3 py-2 text-sm text-muted-foreground">Carregando…</p>
      )}
      {error && (
        <p className="px-3 py-2 text-sm text-destructive">Erro ao carregar auditoria.</p>
      )}
      {!loading && !error && events.length === 0 && (
        <p className="px-3 py-6 text-center text-xs text-muted-foreground">
          Nenhum evento de auditoria registrado.
        </p>
      )}
      {!loading && !error && events.length > 0 && (
        <ItemList type="multiple">
          {events.map((e) => (
            <ItemRow
              key={e.id}
              value={e.id}
              icon={auditIcon(e.severity)}
              title={e.event}
              meta={DATETIME.format(new Date(e.timestamp))}
              subtitle={
                <>
                  {e.actor}
                  {e.detail && <> · {e.detail}</>}
                </>
              }
            >
              <ItemRowDetail>
                {`event:     ${e.event}
severity:  ${e.severity}
actor:     ${e.actor}
timestamp: ${DATETIME.format(new Date(e.timestamp))}${e.detail ? `\ndetail:    ${e.detail}` : ''}
event_id:  ${e.id}`}
              </ItemRowDetail>
            </ItemRow>
          ))}
        </ItemList>
      )}
    </SectionAccordion>
  );
}

/* ── Aggregate ────────────────────────────────────────── */

// Painel operacional do tenant: Consumo + Cobrança + Equipe MJV + Auditoria.
// Jobs vive apenas no Uso global (cross-tenant). Per-tenant, foco fica nas
// sections que o admin MJV investiga ao abrir um cliente específico.
//
// `hideBilling` oculta Cobrança — usado em pseudo-tenants tipo "MJV (interno)".
// `hideUsage` oculta Consumo — usado quando o viewer é mjv-member (não tem acesso
// a métricas agregadas de consumo do cliente).
// `mjvTeam` exibe a seção "Equipe MJV nesse cliente" com o conteúdo pronto
// (lista + contagem) — usado quando o viewer é mjv-admin (commercial) ou
// mjv-member num tenant real. Sem membros, a seção não aparece.
// `internalAudit` faz a seção Auditoria buscar do endpoint real de auditoria
// interna MJV (GET /admin/internals/audit-events) — usado na tela Internos.
// `capacity` é a seção "Capacidade" pronta (`TenantCapacitySection`), logo
// abaixo da Auditoria — só o mjv-admin num tenant real a recebe.
interface Props {
  hideBilling?: boolean;
  hideUsage?: boolean;
  mjvTeam?: { count: number; content: React.ReactNode };
  tenantId?: string;
  internalAudit?: boolean;
  auditRefreshKey?: number;
  capacity?: React.ReactNode;
}

export function OperationsPanel({
  hideBilling = false,
  hideUsage = false,
  mjvTeam,
  tenantId,
  internalAudit = false,
  auditRefreshKey,
  capacity,
}: Props) {
  const [openSections, setOpenSections] = useState<string[]>([]);
  const auditOpen = openSections.includes('auditoria');

  return (
    <Accordion type="multiple" spacing="loose" value={openSections} onValueChange={setOpenSections}>
      {mjvTeam && <MjvTeamSection count={mjvTeam.count}>{mjvTeam.content}</MjvTeamSection>}
      {/* Com `tenantId` é o drill-in de um cliente; sem, é a tela Internos. */}
      {!hideUsage && (tenantId && !internalAudit
        ? <UsageSectionCustomer tenantId={tenantId} />
        : <UsageSectionInternal />)}
      {internalAudit
        ? <AuditSectionInternal key={auditRefreshKey} open={auditOpen} />
        : tenantId && <AuditSection tenantId={tenantId} open={auditOpen} />}
      {capacity}
      {!hideBilling && <BillingSection />}
    </Accordion>
  );
}
