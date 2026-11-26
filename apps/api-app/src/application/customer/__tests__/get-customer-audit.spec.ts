import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GetCustomerAuditUseCase } from '../get-customer-audit.usecase';
import type { InternalAuditRepository, PaginatedInternalAudit } from '../../../domain/internal-audit/internal-audit.repository';
import type { InternalAudit } from '../../../domain/internal-audit/internal-audit.entity';

function makeAuditEntity(actor: string): InternalAudit {
  return {
    id: `audit-${actor}`,
    timestamp: new Date('2024-06-01T10:00:00Z'),
    event: 'Evento teste',
    actor,
    actorRole: 'mjv-member',
    detail: 'detalhe',
    severity: 'info',
  } as unknown as InternalAudit;
}

describe('GetCustomerAuditUseCase', () => {
  let useCase: GetCustomerAuditUseCase;
  let internalAuditRepo: InternalAuditRepository;

  beforeEach(() => {
    internalAuditRepo = {
      save: vi.fn(),
      findPaginated: vi.fn(),
      findByActors: vi.fn(),
      findByTenantId: vi.fn(),
    };
    useCase = new GetCustomerAuditUseCase(internalAuditRepo);
  });

  it('cliente com audits: chama findByTenantId e retorna items mapeados', async () => {
    const auditEntities = [makeAuditEntity('Alice'), makeAuditEntity('Bob')];
    const paginated: PaginatedInternalAudit = {
      items: auditEntities,
      total: 2,
      page: 1,
      limit: 10,
    };
    vi.mocked(internalAuditRepo.findByTenantId).mockResolvedValue(paginated);

    const result = await useCase.execute({ customerId: 'customer-1', page: 1, limit: 10 });

    expect(internalAuditRepo.findByTenantId).toHaveBeenCalledWith('customer-1', 1, 10);
    expect(result.total).toBe(2);
    expect(result.page).toBe(1);
    expect(result.limit).toBe(10);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      id: 'audit-Alice',
      timestamp: '2024-06-01T10:00:00.000Z',
      event: 'Evento teste',
      actor: 'Alice',
      actorRole: 'mjv-member',
      detail: 'detalhe',
      severity: 'info',
    });
  });

  it('cliente sem audits: retorna lista vazia', async () => {
    const paginated: PaginatedInternalAudit = { items: [], total: 0, page: 1, limit: 10 };
    vi.mocked(internalAuditRepo.findByTenantId).mockResolvedValue(paginated);

    const result = await useCase.execute({ customerId: 'customer-1', page: 1, limit: 10 });

    expect(internalAuditRepo.findByTenantId).toHaveBeenCalledWith('customer-1', 1, 10);
    expect(result).toEqual({ items: [], total: 0, page: 1, limit: 10 });
  });

  it('paginação: passa page e limit corretamente para findByTenantId', async () => {
    const paginated: PaginatedInternalAudit = {
      items: [makeAuditEntity('Carlos')],
      total: 15,
      page: 2,
      limit: 5,
    };
    vi.mocked(internalAuditRepo.findByTenantId).mockResolvedValue(paginated);

    const result = await useCase.execute({ customerId: 'customer-1', page: 2, limit: 5 });

    expect(internalAuditRepo.findByTenantId).toHaveBeenCalledWith('customer-1', 2, 5);
    expect(result.page).toBe(2);
    expect(result.limit).toBe(5);
    expect(result.total).toBe(15);
  });
});
