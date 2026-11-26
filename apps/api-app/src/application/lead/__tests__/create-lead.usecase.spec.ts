import { describe, expect, it } from 'vitest';
import { CreateLeadUseCase } from '../create-lead.usecase';
import type { Lead } from '../../../domain/lead/lead.entity';
import type { LeadRepository } from '../../../domain/lead/lead.repository';
import { LeadInvalidEmailError } from '../../../domain/lead/lead.errors';

class InMemoryLeadRepository implements LeadRepository {
  readonly saved: Lead[] = [];
  async save(lead: Lead): Promise<void> {
    this.saved.push(lead);
  }
}

function makeInput(overrides: Partial<Parameters<CreateLeadUseCase['execute']>[0]> = {}) {
  return {
    tenantId: '11111111-1111-1111-1111-111111111111',
    name: 'Ana Souza',
    email: 'ana@exemplo.com.br',
    sessionId: 'fc2f76f7-be12-4489-85b8-f77eaec1c6df',
    ...overrides,
  };
}

describe('CreateLeadUseCase', () => {
  it('persiste o lead e devolve o id', async () => {
    const repo = new InMemoryLeadRepository();
    const useCase = new CreateLeadUseCase(repo);

    const out = await useCase.execute(makeInput({ createdBySub: 'kc-sub-1' }));

    expect(repo.saved).toHaveLength(1);
    const lead = repo.saved[0]!;
    expect(out.id).toBe(lead.id);
    expect(lead.tenantId).toBe('11111111-1111-1111-1111-111111111111');
    expect(lead.email).toBe('ana@exemplo.com.br');
    expect(lead.sessionId).toBe('fc2f76f7-be12-4489-85b8-f77eaec1c6df');
    expect(lead.sourceType).toBe('quali-research');
    expect(lead.createdBySub).toBe('kc-sub-1');
  });

  it('propaga erro de domínio sem persistir', async () => {
    const repo = new InMemoryLeadRepository();
    const useCase = new CreateLeadUseCase(repo);

    await expect(useCase.execute(makeInput({ email: 'nao-e-email' }))).rejects.toBeInstanceOf(
      LeadInvalidEmailError,
    );
    expect(repo.saved).toHaveLength(0);
  });
});
