import { ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type AppRole } from '../roles';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: AppRole[]) => SetMetadata(ROLES_KEY, roles);

export const DEFAULT_REQUIRED_ROLES: AppRole[] = ['mjv-admin'];

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<AppRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) ?? DEFAULT_REQUIRED_ROLES;

    const req = context
      .switchToHttp()
      .getRequest<{ user?: { roles?: string[] } }>();

    const userRoles = req.user?.roles ?? [];

    // OR-match: basta uma das roles exigidas estar presente no token.
    const allowed = requiredRoles.some((role) => userRoles.includes(role));
    if (!allowed) {
      throw new ForbiddenException('Acesso negado: perfil insuficiente');
    }
    return true;
  }
}
