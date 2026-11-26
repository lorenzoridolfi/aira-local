import { Inject, Injectable } from '@nestjs/common';
import { REFRESH_TOKEN_STORE_PORT } from '../../config/constants';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';

/** Entrada do logout. `familyId` deriva do cookie `aira_rt` (`"<familyId>.<secret>"`). */
export interface LogoutInput {
  /** Família de refresh a revogar; ausente quando não há cookie válido. */
  familyId?: string;
}

/**
 * Logout: revoga a família de refresh token no Redis, invalidando todos os
 * refresh subsequentes daquela sessão.
 *
 * Idempotente e tolerante: na ausência de `familyId` (sem cookie / cookie
 * malformado) é um no-op e resolve normalmente. Sempre resolve sem lançar —
 * o controller (T14) limpa o cookie `aira_rt` independentemente do resultado,
 * de modo que um cliente sem sessão válida ainda observe logout bem-sucedido.
 */
@Injectable()
export class LogoutUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_STORE_PORT) private readonly refreshStore: IRefreshTokenStorePort,
  ) {}

  async execute({ familyId }: LogoutInput): Promise<void> {
    if (!familyId) {
      return;
    }
    await this.refreshStore.revokeFamily(familyId);
  }
}
