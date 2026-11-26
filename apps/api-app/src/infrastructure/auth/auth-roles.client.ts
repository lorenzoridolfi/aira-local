import { Injectable } from '@nestjs/common';
import { env } from '../../config/env';
import type { IMemberRoleSyncPort } from '../../application/mjv-assignment/member-role-sync.port';

@Injectable()
export class AuthRolesClient implements IMemberRoleSyncPort {
  async swapMemberRole(keycloakUserId: string, oldRole: string, newRole: string): Promise<void> {
    const res = await fetch(`${env.API_AUTH_URL}/internal/roles/swap`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': env.INTERNAL_UPLOAD_TOKEN,
      },
      body: JSON.stringify({ keycloakUserId, oldRole, newRole }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Falha ao sincronizar role no Keycloak (${res.status}): ${body}`);
    }
  }
}
