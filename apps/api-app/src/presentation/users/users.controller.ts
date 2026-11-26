import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Public } from '../../common/public.decorator';
import { ProvisionUserUseCase } from '../../application/use-cases/provision-user.use-case';
import {
  VerifyCredentialsUseCase,
  type VerifyCredentialsResult,
  type AppUser,
} from '../../application/use-cases/verify-credentials.use-case';
import {
  FindUserByEmailUseCase,
} from '../../application/use-cases/find-user-by-email.use-case';
import { ValidationError } from '../../domain/errors';
import { UserRepository } from '../../infrastructure/prisma/user.repository';

interface ProvisionBody {
  keycloakId: string;
  email: string;
  name: string;
  appRole?: string;
  avatarUrl?: unknown;
}

interface VerifyCredentialsBody {
  email?: unknown;
  password?: unknown;
  tenantId?: unknown;
}

/**
 * Aceita só URL `https://` de até 2 KB como avatar; o resto vira `undefined`
 * (não grava nem apaga). A URL é renderizada como `<img src>` no web.
 */
function avatarUrlFrom(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.startsWith('https://') && raw.length <= 2048
    ? raw
    : undefined;
}

@Controller('internal/users')
@Public()
export class UsersController {
  constructor(
    private readonly provisionUser: ProvisionUserUseCase,
    private readonly verifyCredentials: VerifyCredentialsUseCase,
    private readonly findUserByEmail: FindUserByEmailUseCase,
    private readonly users: UserRepository,
  ) {}

  @Post('provision')
  @HttpCode(200)
  provision(@Body() body: ProvisionBody) {
    return this.provisionUser.execute({ ...body, avatarUrl: avatarUrlFrom(body.avatarUrl) });
  }

  /**
   * Valida credenciais locais (argon2id). Resposta genérica em caso de falha:
   * usuário inexistente, inativo ou sem senha → `{ valid: false }`.
   * NUNCA loga ou retorna a senha / o hash.
   */
  @Post('verify-credentials')
  @HttpCode(200)
  verify(@Body() body: VerifyCredentialsBody): Promise<VerifyCredentialsResult> {
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const tenantId = typeof body.tenantId === 'string' && body.tenantId ? body.tenantId : undefined;
    if (!email || !password) {
      throw new ValidationError('email e password são obrigatórios');
    }
    return this.verifyCredentials.execute(email, password, tenantId);
  }

  /**
   * Busca usuário por e-mail. 200 com `AppUser` (sem passwordHash) ou 404.
   * `tenantId` (opcional) resolve as flags efetivas do cliente selecionado (mjv-*).
   */
  @Get('by-email')
  byEmail(@Query('email') email?: string, @Query('tenantId') tenantId?: string): Promise<AppUser> {
    if (!email) {
      throw new ValidationError('email é obrigatório');
    }
    return this.findUserByEmail.execute(email, tenantId || undefined);
  }

  /**
   * Carimba o último acesso. O api-auth chama no login Google e em cada
   * refresh de sessão — os dois caminhos que não passam por
   * `verify-credentials`, que já carimba sozinho. Sem isto a coluna "último
   * acesso" congelava na data do primeiro login SSO / do último login por senha.
   * No login Google, o corpo traz `avatarUrl` (foto atual do perfil).
   */
  @Post(':id/touch-access')
  @HttpCode(204)
  async touchAccess(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body?: { avatarUrl?: unknown },
  ): Promise<void> {
    await this.users.touchLastAccess(id, avatarUrlFrom(body?.avatarUrl));
  }
}
