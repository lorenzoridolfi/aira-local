import { Injectable } from '@nestjs/common';
import { InternalAudit } from '../../../domain/internal-audit/internal-audit.entity';
import type {
  InternalAuditRepository,
  PaginatedInternalAudit,
} from '../../../domain/internal-audit/internal-audit.repository';

const MOCK_EVENTS: Array<{
  id: string;
  event: string;
  actor: string;
  actorRole: string;
  detail: string | null;
  severity: 'info' | 'warning' | 'critical';
  timestamp: Date;
  createdAt: Date;
}> = [
  { id: 'iau-1', timestamp: new Date('2026-05-30T16:45:00.000Z'), event: 'Acesso administrativo ao painel', actor: 'Bruno Lima (MJV)', actorRole: 'mjv-admin', detail: null, severity: 'info', createdAt: new Date('2026-05-30T16:45:00.000Z') },
  { id: 'iau-2', timestamp: new Date('2026-05-29T14:10:00.000Z'), event: 'Permissão de publicação revogada', actor: 'Ana Silva (MJV)', actorRole: 'mjv-admin', detail: 'Usuário: Carla Mendes', severity: 'warning', createdAt: new Date('2026-05-29T14:10:00.000Z') },
  { id: 'iau-3', timestamp: new Date('2026-05-28T11:30:00.000Z'), event: 'Membro interno adicionado', actor: 'Diego Santos (MJV)', actorRole: 'mjv-member', detail: 'Novo membro: Eduardo Costa', severity: 'info', createdAt: new Date('2026-05-28T11:30:00.000Z') },
  { id: 'iau-4', timestamp: new Date('2026-05-27T09:05:00.000Z'), event: 'Login falho (5x em 10min)', actor: 'desconhecido', actorRole: 'unknown', detail: 'Tentativa bloqueada por rate-limit', severity: 'critical', createdAt: new Date('2026-05-27T09:05:00.000Z') },
  { id: 'iau-5', timestamp: new Date('2026-05-25T15:22:00.000Z'), event: 'Role promovida para admin', actor: 'Bruno Lima (MJV)', actorRole: 'mjv-admin', detail: 'Usuário: Fernanda Rocha', severity: 'warning', createdAt: new Date('2026-05-25T15:22:00.000Z') },
  { id: 'iau-6', timestamp: new Date('2026-05-23T10:48:00.000Z'), event: 'Cota de tokens alterada', actor: 'Ana Silva (MJV)', actorRole: 'mjv-admin', detail: '500k → 1M tokens/mês', severity: 'info', createdAt: new Date('2026-05-23T10:48:00.000Z') },
  { id: 'iau-7', timestamp: new Date('2026-05-20T13:00:00.000Z'), event: 'Permissão de publicação concedida', actor: 'Diego Santos (MJV)', actorRole: 'mjv-member', detail: 'Usuário: Bruno Lima', severity: 'info', createdAt: new Date('2026-05-20T13:00:00.000Z') },
  { id: 'iau-8', timestamp: new Date('2026-05-18T08:35:00.000Z'), event: 'Workspace interno removido', actor: 'Ana Silva (MJV)', actorRole: 'mjv-admin', detail: 'Workspace: Projetos Legados', severity: 'warning', createdAt: new Date('2026-05-18T08:35:00.000Z') },
  { id: 'iau-9', timestamp: new Date('2026-05-15T17:20:00.000Z'), event: 'Membro interno removido', actor: 'Bruno Lima (MJV)', actorRole: 'mjv-admin', detail: 'Usuário: Roberto Alves', severity: 'warning', createdAt: new Date('2026-05-15T17:20:00.000Z') },
  { id: 'iau-10', timestamp: new Date('2026-05-10T12:00:00.000Z'), event: 'Configuração de sessão atualizada', actor: 'Diego Santos (MJV)', actorRole: 'mjv-member', detail: 'Timeout: 30min → 60min', severity: 'info', createdAt: new Date('2026-05-10T12:00:00.000Z') },
];

// @mock — usado apenas em testes. Em produção o InternalsModule usa PrismaInternalAuditRepository.
@Injectable()
export class MockInternalAuditRepository implements InternalAuditRepository {
  private store = MOCK_EVENTS.map((e) => InternalAudit.reconstitute(e));

  async save(event: InternalAudit): Promise<void> {
    const idx = this.store.findIndex((e) => e.id === event.id);
    if (idx >= 0) {
      this.store[idx] = event;
    } else {
      this.store.unshift(event);
    }
  }

  async findPaginated(page: number, limit: number): Promise<PaginatedInternalAudit> {
    const sorted = [...this.store]
      .filter((e) => e.actorRole.startsWith('mjv-'))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const items = sorted.slice((page - 1) * limit, page * limit);
    return { items, total: sorted.length, page, limit };
  }

  async findByActors(actors: string[], page: number, limit: number): Promise<PaginatedInternalAudit> {
    const sorted = [...this.store]
      .filter((e) => actors.includes(e.actor))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const items = sorted.slice((page - 1) * limit, page * limit);
    return { items, total: sorted.length, page, limit };
  }

  async findByTenantId(tenantId: string, page: number, limit: number): Promise<PaginatedInternalAudit> {
    const sorted = [...this.store]
      .filter((e) => e.tenantId === tenantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const items = sorted.slice((page - 1) * limit, page * limit);
    return { items, total: sorted.length, page, limit };
  }
}
