import { Injectable, Logger } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { jwtVerify, importSPKI } from 'jose';
import type { Socket } from 'socket.io';
import { env } from '../../../config/env';

export interface WsUser {
  userId: string;
  tenantId: string;
  email: string;
  /**
   * Roles do `realm_access.roles` do JWT — as mesmas que o gateway HTTP repassa em
   * `x-app-roles`. O `ChatGateway` precisa delas para o `resolveTenantScope`.
   */
  roles: string[];
}

@Injectable()
export class WsJwtGuard implements CanActivate {
  private readonly logger = new Logger(WsJwtGuard.name);
  private publicKey: Awaited<ReturnType<typeof importSPKI>> | null = null;

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const client = context.switchToWs().getClient<Socket>();
    const token =
      (client.handshake.query?.token as string) ||
      client.handshake.auth?.token ||
      client.handshake.headers?.authorization?.replace('Bearer ', '');

    if (!token) {
      this.disconnect(client, 'Token ausente');
      return false;
    }

    try {
      const key = await this.getPublicKey();
      if (!key) {
        this.disconnect(client, 'Chave pública não configurada');
        return false;
      }

      const { payload } = await jwtVerify(token, key, {
        algorithms: ['RS256'],
        issuer: env.AUTH_ISSUER,
      });

      const userId = payload.sub;
      const tenantId = payload.tenant_id as string | undefined;
      const email = payload.email as string | undefined;

      if (!userId || !tenantId || !email) {
        this.disconnect(client, 'Claims incompletas');
        return false;
      }

      const realmAccess = payload.realm_access as { roles?: unknown } | undefined;
      const roles = Array.isArray(realmAccess?.roles)
        ? realmAccess.roles.filter((r): r is string => typeof r === 'string')
        : [];

      client.data.user = { userId, tenantId, email, roles } satisfies WsUser;
      return true;
    } catch (err) {
      this.logger.warn(`JWT validation failed: ${(err as Error).message}`);
      this.disconnect(client, 'Token inválido');
      return false;
    }
  }

  private disconnect(client: Socket, reason: string): void {
    client.emit('error', { code: 4001, message: reason });
    client.disconnect(true);
  }

  private async getPublicKey() {
    if (this.publicKey) return this.publicKey;
    if (!env.AUTH_JWT_PUBLIC_KEY) return null;
    this.publicKey = await importSPKI(env.AUTH_JWT_PUBLIC_KEY, 'RS256');
    return this.publicKey;
  }
}
