import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LogoutUseCase } from './logout.usecase';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';

describe('LogoutUseCase', () => {
  let refreshStore: { [K in keyof IRefreshTokenStorePort]: ReturnType<typeof vi.fn> };
  let useCase: LogoutUseCase;

  beforeEach(() => {
    refreshStore = {
      issue: vi.fn(),
      rotate: vi.fn(),
      revokeFamily: vi.fn(async () => undefined),
    };
    useCase = new LogoutUseCase(refreshStore as unknown as IRefreshTokenStorePort);
  });

  it('revoga a família quando familyId está presente', async () => {
    await expect(useCase.execute({ familyId: 'fam-123' })).resolves.toBeUndefined();

    expect(refreshStore.revokeFamily).toHaveBeenCalledTimes(1);
    expect(refreshStore.revokeFamily).toHaveBeenCalledWith('fam-123');
  });

  it('é no-op idempotente quando familyId está ausente', async () => {
    await expect(useCase.execute({})).resolves.toBeUndefined();

    expect(refreshStore.revokeFamily).not.toHaveBeenCalled();
  });
});
