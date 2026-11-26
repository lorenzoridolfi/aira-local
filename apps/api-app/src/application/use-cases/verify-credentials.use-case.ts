import { Inject, Injectable } from '@nestjs/common';
import { UserRepository } from '../../infrastructure/prisma/user.repository';
import { PasswordService } from '../../infrastructure/users/password.service';
import {
  MJV_ASSIGNMENT_REPOSITORY,
  type MjvAssignmentRepository,
} from '../../domain/mjv-assignment/mjv-assignment.repository';
import { resolveUserFeatureFlags } from './resolve-user-feature-flags';
import { GetTenantToolsUseCase } from '../customer/get-tenant-tools.usecase';
import type { SessionTenantTools } from '../../domain/shared/tenant-tools.types';

/**
 * Projeção pública de usuário para o contrato interno api-app → api-auth.
 * NUNCA contém `passwordHash`.
 */
export interface AppUser {
  id: string;
  email: string;
  name: string;
  appRole: string;
  tenantId: string;
  status: string;
  /** Foto do perfil Google gravada no último login SSO; `null` sem foto. */
  avatarUrl: string | null;
  /** Flags do próprio usuário no contexto de tenant atual (mapa plano, sem teto).
   *  Decidem as ações. Omitido sem contexto. */
  featureFlags?: Record<string, boolean>;
  /** Tools e Quali do `tools_enabled` do cliente em contexto, sem a flag do
   *  usuário — o sidebar e os guards de área do web decidem por elas. Omitido
   *  sem cliente em contexto. */
  tenantTools?: SessionTenantTools;
}

export interface VerifyCredentialsResult {
  valid: boolean;
  user?: AppUser;
}

@Injectable()
export class VerifyCredentialsUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly passwordService: PasswordService,
    @Inject(MJV_ASSIGNMENT_REPOSITORY)
    private readonly assignmentRepo: MjvAssignmentRepository,
    private readonly getTenantTools: GetTenantToolsUseCase,
  ) {}

  async execute(
    email: string,
    password: string,
    tenantId?: string,
  ): Promise<VerifyCredentialsResult> {
    const user = await this.userRepository.findByEmailGlobally(email);

    // Usuário inexistente, inativo ou sem senha local → inválido (sem distinguir o motivo).
    if (user?.status !== 'active' || !user.passwordHash) {
      return { valid: false };
    }

    // Nunca logar `password`.
    const valid = await this.passwordService.verify(user.passwordHash, password);
    if (!valid) {
      return { valid: false };
    }

    // Carimba o último acesso. A posição é requisito, não estilo: só se chega
    // aqui depois dos early returns de usuário inexistente / `disabled` / sem
    // senha local E depois da senha conferir. Uma tentativa RECUSADA que
    // registrasse acesso mentiria de forma plausível — pior que não registrar.
    //
    // O erro é engolido de propósito: um campo de registro não pode negar uma
    // autenticação válida. Se a escrita falhar, a pessoa entra e a única perda é
    // a precisão da coluna "último acesso".
    try {
      await this.userRepository.touchLastAccess(user.id);
    } catch {
      // Sem `logger` aqui: este use case não tem um, e introduzir um só para
      // isto puxaria dependência nova no caminho de autenticação.
    }

    const flags = await resolveUserFeatureFlags(
      user,
      this.assignmentRepo,
      tenantId,
      this.getTenantTools,
    );
    return { valid: true, user: { ...toAppUser(user), ...flags } };
  }
}

export function toAppUser(user: {
  id: string;
  email: string;
  name: string;
  appRole: string;
  tenantId: string;
  status: string;
  avatarUrl?: string | null;
}): AppUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    appRole: user.appRole,
    tenantId: user.tenantId,
    status: user.status,
    avatarUrl: user.avatarUrl ?? null,
  };
}
