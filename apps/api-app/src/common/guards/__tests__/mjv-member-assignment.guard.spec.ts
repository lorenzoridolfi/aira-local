import type { ExecutionContext } from '@nestjs/common';
import { ForbiddenException } from '@nestjs/common';
import type { MjvAssignmentRepository } from '../../../domain/mjv-assignment/mjv-assignment.repository';

import { MjvMemberAssignmentGuard } from '../mjv-member-assignment.guard';

const SUB = '11111111-1111-1111-1111-111111111111';
const CUSTOMER = '22222222-2222-2222-2222-222222222222';

function ctx(opts: {
  roles?: string[];
  sub?: string;
  params?: Record<string, string>;
}): ExecutionContext {
  const req = {
    headers: opts.sub === undefined ? {} : { 'x-user-sub': opts.sub },
    params: opts.params ?? {},
    user: opts.roles === undefined ? undefined : { roles: opts.roles },
  };
  return {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function guardWith(associado: boolean) {
  const existsAssignment = vi.fn().mockResolvedValue(associado);
  const repo = { existsAssignment } as unknown as MjvAssignmentRepository;
  return { guard: new MjvMemberAssignmentGuard(repo), existsAssignment };
}

describe('MjvMemberAssignmentGuard', () => {
  it('mjv-member associado ao :customerId passa, consultando (sub, customerId)', async () => {
    const { guard, existsAssignment } = guardWith(true);
    await expect(
      guard.canActivate(ctx({ roles: ['mjv-member'], sub: SUB, params: { customerId: CUSTOMER } })),
    ).resolves.toBe(true);
    expect(existsAssignment).toHaveBeenCalledWith(SUB, CUSTOMER);
  });

  it('lê o :id quando a rota não tem :customerId', async () => {
    const { guard, existsAssignment } = guardWith(true);
    await expect(
      guard.canActivate(ctx({ roles: ['mjv-member'], sub: SUB, params: { id: CUSTOMER } })),
    ).resolves.toBe(true);
    expect(existsAssignment).toHaveBeenCalledWith(SUB, CUSTOMER);
  });

  it('mjv-member NÃO associado -> 403', async () => {
    const { guard } = guardWith(false);
    await expect(
      guard.canActivate(ctx({ roles: ['mjv-member'], sub: SUB, params: { customerId: CUSTOMER } })),
    ).rejects.toThrow(ForbiddenException);
  });

  it('mjv-member sem x-user-sub -> 403 sem consultar o repositório', async () => {
    const { guard, existsAssignment } = guardWith(true);
    await expect(
      guard.canActivate(ctx({ roles: ['mjv-member'], params: { customerId: CUSTOMER } })),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(ctx({ roles: ['mjv-member'], sub: '  ', params: { customerId: CUSTOMER } })),
    ).rejects.toThrow(ForbiddenException);
    expect(existsAssignment).not.toHaveBeenCalled();
  });

  it('mjv-member sem parâmetro de cliente -> 403 sem consultar o repositório', async () => {
    const { guard, existsAssignment } = guardWith(true);
    await expect(guard.canActivate(ctx({ roles: ['mjv-member'], sub: SUB }))).rejects.toThrow(
      ForbiddenException,
    );
    expect(existsAssignment).not.toHaveBeenCalled();
  });

  it.each([
    ['mjv-admin', ['mjv-admin']],
    ['customer-admin', ['customer-admin']],
    ['mjv-member que também é mjv-admin', ['mjv-member', 'mjv-admin']],
  ])('%s passa sem consultar o repositório', async (_nome, roles) => {
    const { guard, existsAssignment } = guardWith(false);
    await expect(
      guard.canActivate(ctx({ roles, params: { customerId: CUSTOMER } })),
    ).resolves.toBe(true);
    expect(existsAssignment).not.toHaveBeenCalled();
  });

  it('sem req.user passa — negar por role é papel do RolesGuard, que roda antes', async () => {
    const { guard, existsAssignment } = guardWith(false);
    await expect(guard.canActivate(ctx({ params: { customerId: CUSTOMER } }))).resolves.toBe(true);
    expect(existsAssignment).not.toHaveBeenCalled();
  });
});
