import { NotImplementedException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

// `env` real valida vars via Zod e chama process.exit fora do runtime; a guarda só
// lê o token interno. vi.mock é içado acima dos imports.
vi.mock('../../config/env', () => ({
  env: { INTERNAL_UPLOAD_TOKEN: 'token-interno-valido' },
}));

import { InternalRolesController } from './internal-roles.controller';

/**
 * Pós-remoção do Keycloak Admin, as rotas internas de papéis são stubs 501. A
 * proteção por x-internal-token (InternalTokenGuard) é preservada; este teste
 * cobre que os handlers respondem 501 (ver .specs/features/remover-keycloak).
 */
describe('InternalRolesController (stub 501)', () => {
  const controller = new InternalRolesController();
  const handlers: Array<keyof InternalRolesController> = ['swapRole', 'provisionAdmin'];

  it.each(handlers)('%s lança NotImplementedException (501)', (handler) => {
    const call = () => (controller[handler] as () => never)();
    expect(call).toThrow(NotImplementedException);
    try {
      call();
    } catch (err) {
      expect((err as NotImplementedException).getStatus()).toBe(501);
    }
  });
});

/**
 * A guarda é a única parte VIVA deste arquivo — os handlers são stubs 501, mas o
 * `x-internal-token` continua sendo o contrato que a api-app usa. Ela não é
 * exportada, então é obtida pela metadata que o `@UseGuards` grava no controller:
 * assim o teste também prova que o controller CONTINUA protegido, o que uma
 * instanciação direta da classe não provaria.
 */
function guardaDoController(): { canActivate: (ctx: ExecutionContext) => boolean } {
  const guardas = Reflect.getMetadata('__guards__', InternalRolesController) as Array<
    new () => { canActivate: (ctx: ExecutionContext) => boolean }
  >;
  const Guarda = guardas?.[0];
  if (!Guarda) {
    throw new Error('InternalRolesController está SEM guarda — o x-internal-token não protege mais as rotas');
  }
  return new Guarda();
}

function makeCtx(token?: string) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ header: (nome: string) => (nome === 'x-internal-token' ? token : undefined) }),
    }),
  } as unknown as ExecutionContext;
}

describe('InternalTokenGuard', () => {
  it('deixa passar quando o x-internal-token confere com o env', () => {
    expect(guardaDoController().canActivate(makeCtx('token-interno-valido'))).toBe(true);
  });

  // Os dois ramos do `!token || token !== env.INTERNAL_UPLOAD_TOKEN`. O primeiro
  // (header ausente) e o segundo (token errado) precisam responder IGUAL: 401 sem
  // dizer qual dos dois foi — distinguir os casos entregaria a existência do token.
  // Anotada pelo mesmo motivo do correlation-id.middleware.spec: `undefined` junto
  // de `string` na tabela produz união de tuplas e o `it.each` recusa a aridade.
  const REJEITADOS: Array<[string | undefined, string]> = [
    [undefined, 'header ausente'],
    ['', 'header vazio'],
    ['token-errado', 'token diferente do env'],
  ];
  it.each(REJEITADOS)('rejeita com 401 quando %s (%s)', (token) => {
    const guarda = guardaDoController();

    expect(() => guarda.canActivate(makeCtx(token))).toThrow(UnauthorizedException);
    try {
      guarda.canActivate(makeCtx(token));
    } catch (err) {
      expect((err as UnauthorizedException).getStatus()).toBe(401);
      expect((err as UnauthorizedException).message).toBe('token interno inválido');
    }
  });
});
