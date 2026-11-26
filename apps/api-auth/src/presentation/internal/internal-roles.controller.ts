import {
  CanActivate,
  Controller,
  ExecutionContext,
  Injectable,
  NotImplementedException,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { env } from '../../config/env';

/**
 * Stubs 501 — a gestão de papéis dependia do Keycloak Admin, removido (ver
 * .specs/features/remover-keycloak). Os paths e a proteção por x-internal-token
 * são preservados como contrato para a api-app e para a futura reimplementação.
 * Cada rota responde 501 Not Implemented após passar pela guarda.
 */
const ROLES_REIMPL_MESSAGE = 'Gestão de papéis em reimplementação';

@Injectable()
class InternalTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const token = req.header('x-internal-token');
    if (!token || token !== env.INTERNAL_UPLOAD_TOKEN) {
      throw new UnauthorizedException('token interno inválido');
    }
    return true;
  }
}

@Controller('internal/roles')
@UseGuards(InternalTokenGuard)
export class InternalRolesController {
  @Post('swap')
  swapRole(): never {
    throw new NotImplementedException(ROLES_REIMPL_MESSAGE);
  }

  @Post('users/provision-admin')
  provisionAdmin(): never {
    throw new NotImplementedException(ROLES_REIMPL_MESSAGE);
  }
}
