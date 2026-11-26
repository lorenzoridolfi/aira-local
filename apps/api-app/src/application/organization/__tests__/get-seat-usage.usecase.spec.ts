import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GetSeatUsageUseCase } from '../get-seat-usage.usecase';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';
import { Invitation } from '../../../domain/invitation/invitation.entity';
import type { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import type { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import type { InvitationRepository } from '../../../domain/invitation/invitation.repository';

const TENANT = '11111111-1111-4111-8111-111111111111';
const AGORA = new Date('2026-09-11T12:00:00.000Z');
const DIA = 24 * 60 * 60 * 1000;

describe('GetSeatUsageUseCase', () => {
  let customerFindById: ReturnType<typeof vi.fn>;
  let countActiveByTenant: ReturnType<typeof vi.fn>;
  let countUsableByTenant: ReturnType<typeof vi.fn>;
  let useCase: GetSeatUsageUseCase;

  beforeEach(() => {
    customerFindById = vi.fn().mockResolvedValue({ toProps: () => ({ seatsLimit: 10 }) });
    countActiveByTenant = vi.fn().mockResolvedValue(0);
    countUsableByTenant = vi.fn().mockResolvedValue(0);

    useCase = new GetSeatUsageUseCase(
      { findById: customerFindById } as unknown as CustomerAccountRepository,
      { countActiveByTenant } as unknown as CustomerMemberRepository,
      { countUsableByTenant } as unknown as InvitationRepository,
    );
  });

  const executar = (now = AGORA) => useCase.execute({ tenantId: TENANT, now });

  it('soma usuários ativos e convites pendentes (RN-CLA-005)', async () => {
    countActiveByTenant.mockResolvedValue(4);
    countUsableByTenant.mockResolvedValue(3);

    await expect(executar()).resolves.toEqual({ used: 7, limit: 10 });
  });

  it('⚠️ um convite pendente OCUPA assento — é o que torna o aceite neutro', async () => {
    // Se o convite não reservasse, seria possível convidar mais gente do que o
    // plano cabe e a conta só estourar quando todos aceitassem.
    countActiveByTenant.mockResolvedValue(0);
    countUsableByTenant.mockResolvedValue(2);

    expect((await executar()).used).toBe(2);
  });

  it('repassa o mesmo instante às duas contagens', async () => {
    await executar();

    expect(countUsableByTenant).toHaveBeenCalledWith(TENANT, AGORA);
    expect(countActiveByTenant).toHaveBeenCalledWith(TENANT);
  });

  it('sem instante explícito, usa o relógio', async () => {
    await useCase.execute({ tenantId: TENANT });

    expect(countUsableByTenant.mock.calls[0]![1]).toBeInstanceOf(Date);
  });

  it('seatsLimit nulo devolve limit null — plano sem teto', async () => {
    customerFindById.mockResolvedValue({ toProps: () => ({ seatsLimit: null }) });
    countActiveByTenant.mockResolvedValue(99);

    await expect(executar()).resolves.toEqual({ used: 99, limit: null });
  });

  it('seatsLimit ausente também vira null, não undefined', async () => {
    customerFindById.mockResolvedValue({ toProps: () => ({}) });

    expect((await executar()).limit).toBeNull();
  });

  it('organização inexistente lança CustomerNotFoundError', async () => {
    customerFindById.mockResolvedValue(null);

    await expect(executar()).rejects.toThrow(CustomerNotFoundError);
  });

  describe('remaining', () => {
    it('devolve quantos convites ainda cabem', async () => {
      countActiveByTenant.mockResolvedValue(4);
      countUsableByTenant.mockResolvedValue(3);

      await expect(useCase.remaining({ tenantId: TENANT, now: AGORA })).resolves.toBe(3);
    });

    it('nunca devolve negativo, mesmo com o teto estourado por rebaixamento', async () => {
      countActiveByTenant.mockResolvedValue(20);

      await expect(useCase.remaining({ tenantId: TENANT, now: AGORA })).resolves.toBe(0);
    });

    it('plano sem teto devolve null, não Infinity', async () => {
      customerFindById.mockResolvedValue({ toProps: () => ({ seatsLimit: null }) });

      await expect(useCase.remaining({ tenantId: TENANT, now: AGORA })).resolves.toBeNull();
    });
  });

  describe('o que NÃO conta', () => {
    // A contagem de convites é responsabilidade do repositório (filtra `pending`
    // dentro da validade). Aqui se prova que o caso de uso não a contorna: o que
    // vier de lá entra na soma como veio.
    it('expirado, revogado e aceito ficam fora porque o repositório os exclui', async () => {
      const vencido = Invitation.create({
        tenantId: TENANT,
        email: 'a@cliente.com',
        now: new Date(AGORA.getTime() - 8 * DIA),
      }).invitation;
      expect(vencido.isUsable(AGORA)).toBe(false);

      countUsableByTenant.mockResolvedValue(0);
      countActiveByTenant.mockResolvedValue(1);

      expect((await executar()).used).toBe(1);
    });
  });
});
