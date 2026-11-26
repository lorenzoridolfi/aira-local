import { RemoveMjvMemberFromCustomerUseCase } from '../remove-mjv-member-from-customer.usecase';
import type { MjvAssignmentRepository } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import type { InternalAuditRepository } from '../../../domain/internal-audit/internal-audit.repository';
import type { InternalAudit } from '../../../domain/internal-audit/internal-audit.entity';
import { MjvAssignmentNotFoundError } from '../../../domain/mjv-assignment/mjv-assignment.errors';

function makeRepos(pares: Array<[string, string]>) {
  const assignments = new Set(pares.map(([u, c]) => `${u}|${c}`));
  const assignmentRepo = {
    deleteByUserAndCustomer: vi.fn(async (u: string, c: string) => assignments.delete(`${u}|${c}`)),
  } as unknown as MjvAssignmentRepository;
  const saved: InternalAudit[] = [];
  const auditRepo = {
    save: vi.fn(async (e: InternalAudit) => { saved.push(e); }),
  } as unknown as InternalAuditRepository;
  return { assignments, assignmentRepo, auditRepo, saved };
}

describe('RemoveMjvMemberFromCustomerUseCase', () => {
  it('desfaz só a atribuição àquele cliente', async () => {
    const r = makeRepos([['mjv-1', 'cust-1'], ['mjv-1', 'cust-2']]);
    const useCase = new RemoveMjvMemberFromCustomerUseCase(r.assignmentRepo, r.auditRepo);

    await useCase.execute({ customerId: 'cust-1', mjvUserId: 'mjv-1' });

    expect([...r.assignments]).toEqual(['mjv-1|cust-2']);
  });

  it('grava auditoria com o ator', async () => {
    const r = makeRepos([['mjv-1', 'cust-1']]);
    const useCase = new RemoveMjvMemberFromCustomerUseCase(r.assignmentRepo, r.auditRepo);

    await useCase.execute({ customerId: 'cust-1', mjvUserId: 'mjv-1', actorName: 'Admin', actorRole: 'mjv-admin' });

    expect(r.saved).toHaveLength(1);
    expect(r.saved[0]!.toProps()).toMatchObject({ event: 'Remoção de cliente', actor: 'Admin' });
  });

  it('sem atribuição: MjvAssignmentNotFoundError e nada auditado', async () => {
    const r = makeRepos([]);
    const useCase = new RemoveMjvMemberFromCustomerUseCase(r.assignmentRepo, r.auditRepo);

    await expect(useCase.execute({ customerId: 'cust-1', mjvUserId: 'mjv-1' })).rejects.toThrow(
      MjvAssignmentNotFoundError,
    );
    expect(r.saved).toHaveLength(0);
  });

  it('falha da auditoria não desfaz a remoção', async () => {
    const r = makeRepos([['mjv-1', 'cust-1']]);
    (r.auditRepo.save as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('down'));
    const useCase = new RemoveMjvMemberFromCustomerUseCase(r.assignmentRepo, r.auditRepo);

    await expect(useCase.execute({ customerId: 'cust-1', mjvUserId: 'mjv-1' })).resolves.toBeUndefined();
    expect(r.assignments.size).toBe(0);
  });
});
