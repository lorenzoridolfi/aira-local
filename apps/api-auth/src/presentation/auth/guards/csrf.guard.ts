import { timingSafeEqual } from 'node:crypto';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { CsrfError } from '../../../domain/errors';

interface CsrfRequest {
  cookies?: Record<string, string | undefined>;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * CSRF double-submit guard: o cookie `aira_csrf` (não-HttpOnly) deve bater com o
 * header `X-CSRF-Token`. Aplica-se a rotas que mutam estado via cookie de sessão
 * (ex.: /auth/refresh, /auth/logout). Assume cookie-parser ativo no main.ts (T14).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<CsrfRequest>();

    const cookieToken = request.cookies?.['aira_csrf'];
    const headerValue = request.headers['x-csrf-token'];
    const headerToken = Array.isArray(headerValue) ? headerValue[0] : headerValue;

    // Nunca logar os valores dos tokens.
    if (!cookieToken || !headerToken) {
      throw new CsrfError('CSRF token ausente');
    }

    if (!this.constantTimeEquals(cookieToken, headerToken)) {
      throw new CsrfError('CSRF token inválido');
    }

    return true;
  }

  private constantTimeEquals(a: string, b: string): boolean {
    const bufferA = Buffer.from(a, 'utf8');
    const bufferB = Buffer.from(b, 'utf8');

    // timingSafeEqual exige buffers de mesmo tamanho; tamanhos diferentes => falha.
    if (bufferA.length !== bufferB.length) {
      return false;
    }

    return timingSafeEqual(bufferA, bufferB);
  }
}
