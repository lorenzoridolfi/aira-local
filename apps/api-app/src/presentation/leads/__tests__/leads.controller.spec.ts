import { describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { LeadsController } from '../leads.controller';
import { ValidationError } from '../../../domain/errors/domain-error';
import type { CreateLeadUseCase } from '../../../application/lead/create-lead.usecase';

function makeUseCase(id = 'lead-1') {
  return { execute: vi.fn().mockResolvedValue({ id }) } as unknown as CreateLeadUseCase;
}

function req(body: unknown): Request {
  return { body } as Request;
}

describe('LeadsController — POST /leads', () => {
  const validBody = {
    name: 'Ana Souza',
    email: 'ana@exemplo.com.br',
    sessionId: 'fc2f76f7-be12-4489-85b8-f77eaec1c6df',
  };

  it('cria lead e devolve o id', async () => {
    const useCase = makeUseCase('lead-abc');
    const controller = new LeadsController(useCase);

    const out = await controller.create(req(validBody), 'tenant-1', 'kc-sub-1');

    expect(out).toEqual({ id: 'lead-abc' });
    expect(useCase.execute).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      name: 'Ana Souza',
      email: 'ana@exemplo.com.br',
      sessionId: 'fc2f76f7-be12-4489-85b8-f77eaec1c6df',
      sourceType: undefined,
      createdBySub: 'kc-sub-1',
    });
  });

  it('ignora tenantId e createdBySub enviados no corpo — usa só os headers', async () => {
    const useCase = makeUseCase();
    const controller = new LeadsController(useCase);

    await controller.create(
      req({ ...validBody, tenantId: 'tenant-do-atacante', createdBySub: 'sub-forjado' }),
      'tenant-real',
      'kc-sub-real',
    );

    expect(useCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-real', createdBySub: 'kc-sub-real' }),
    );
  });

  it('repassa o sourceType quando informado', async () => {
    const useCase = makeUseCase();
    const controller = new LeadsController(useCase);

    await controller.create(
      req({ ...validBody, sourceType: 'ai-squad-session' }),
      'tenant-1',
      'kc-sub-1',
    );

    expect(useCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: 'ai-squad-session' }),
    );
  });

  it('rejeita corpo inválido com ValidationError (422)', async () => {
    const useCase = makeUseCase();
    const controller = new LeadsController(useCase);

    for (const body of [
      { ...validBody, name: '' },
      { ...validBody, sessionId: '' },
      { ...validBody, sourceType: 'origem-desconhecida' },
      { name: 'Ana' },
      null,
    ]) {
      await expect(controller.create(req(body), 'tenant-1', 'kc-sub-1')).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    expect(useCase.execute).not.toHaveBeenCalled();
  });
});

/* ── Autorização declarada no controller, via guard real + Reflector ── */

function ctx(roles: string[] | undefined): ExecutionContext {
  return {
    getHandler: () => LeadsController.prototype.create,
    getClass: () => LeadsController,
    switchToHttp: () => ({ getRequest: () => (roles ? { user: { roles } } : {}) }),
  } as unknown as ExecutionContext;
}

describe('LeadsController — autorização (RolesGuard)', () => {
  const guard = new RolesGuard(new Reflector());

  it.each(['mjv-admin', 'mjv-member', 'customer-admin', 'customer-member'])(
    'permite %s',
    (role) => {
      expect(guard.canActivate(ctx([role]))).toBe(true);
    },
  );

  it('nega quando o token não traz nenhuma role exigida', () => {
    expect(() => guard.canActivate(ctx(['outra-role']))).toThrow(ForbiddenException);
  });

  it('nega quando não há req.user', () => {
    expect(() => guard.canActivate(ctx(undefined))).toThrow(ForbiddenException);
  });
});
