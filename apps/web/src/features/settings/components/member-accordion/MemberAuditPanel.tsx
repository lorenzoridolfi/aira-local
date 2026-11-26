// Panel read-only do accordion do MembersList (§3.7 do design doc).
// Mostra os últimos 5 eventos de mudança de permissão do member.

import type { Member } from '@/features/settings/types';
import type { FeatureKey } from '@/providers/AuthProvider';
import { MOCK_AUDIT_LOG, type PermissionAuditEvent } from '@/mocks';

const DATETIME_FMT = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

// Labels PT-BR pra cada FeatureKey — usado em eventos de revoke/grant.
//
// As chaves antigas (`run_quali`, `generate_personas`) continuam aqui porque o
// audit log é HISTÓRICO: os eventos gravados antes da unificação carregam o
// nome de então, e o backfill das flags não reescreve auditoria. Sem elas, uma
// entrada antiga mostraria a chave crua no lugar do rótulo.
const FEATURE_LABEL: Record<FeatureKey | string, string> = {
  pesquisa_quali: 'Pesquisa Quali',
  personas_sinteticas: 'criação de personas',
  ai_squad: 'AI Squads',
  create_workspace: 'criar espaço',
  workspaces: 'espaços',
  demo_febraban: 'perfil demo-febraban',
  run_quali: 'Pesquisa Quali',
  generate_personas: 'criação de personas',
};

function formatRelativeOrAbsolute(iso: string): string {
  const date = new Date(iso);
  const ms = Date.now() - date.getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `há ${d}d`;
  return DATETIME_FMT.format(date);
}

function formatChangeKind(e: PermissionAuditEvent): string {
  const actor = e.actor_name;
  const p = e.payload as Record<string, unknown>;
  switch (e.change_kind) {
    case 'feature_revoked': {
      const key = String(p.feature_key);
      const label = FEATURE_LABEL[key as FeatureKey] ?? key;
      return `${actor} revogou acesso a ${label}`;
    }
    case 'feature_granted': {
      const key = String(p.feature_key);
      const label = FEATURE_LABEL[key as FeatureKey] ?? key;
      return `${actor} concedeu acesso a ${label}`;
    }
    case 'workspace_added':
      return `${actor} adicionou ao espaço "${p.workspace_name ?? p.workspace_id}"`;
    case 'workspace_removed':
      return `${actor} removeu do espaço "${p.workspace_name ?? p.workspace_id}"`;
    case 'role_promoted':
      return `${actor} promoveu para ${p.new_role}`;
    case 'role_demoted':
      return `${actor} alterou role para ${p.new_role}`;
    case 'tenant_assigned':
      return `${actor} atribuiu o cliente "${p.tenant_name ?? p.tenant_id}"`;
    case 'tenant_unassigned':
      return `${actor} removeu o cliente "${p.tenant_name ?? p.tenant_id}"`;
    case 'can_publish_toggled':
      return `${actor} ${p.new_value ? 'ativou' : 'desativou'} permissão de publicar`;
    default:
      return `${actor} alterou permissões`;
  }
}

interface Props {
  member: Pick<Member, 'id'>;
}

export function MemberAuditPanel({ member }: Props) {
  const events = MOCK_AUDIT_LOG
    .filter((e) => e.target_id === member.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 5);

  if (events.length === 0) {
    return (
      <div className="text-xs text-muted-foreground italic">
        Nenhum evento registrado.
      </div>
    );
  }

  return (
    <ul className="flex flex-col">
      {events.map((e) => (
        <li
          key={e.id}
          className="flex items-baseline justify-between gap-3 py-1.5 border-b border-border/50 last:border-0"
        >
          <span className="text-xs text-foreground">{formatChangeKind(e)}</span>
          <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
            {formatRelativeOrAbsolute(e.created_at)}
          </span>
        </li>
      ))}
    </ul>
  );
}
