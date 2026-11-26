import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { InternalMigrateController } from '../internal-migrate.controller';
import { BackfillTenantAdminsUseCase } from '../../../application/customer/backfill-tenant-admins.usecase';
import { env } from '../../../config/env';

// `/internal/migrate/tenant-admins` dispara um backfill em cima dos dados de TODOS os
// tenants. A única coisa entre a internet e essa rota é o `InternalTokenGuard`, que
// compara o header `x-internal-token` com `env.INTERNAL_UPLOAD_TOKEN`.
//
// ⚠️ O guard não é exportado — é uma classe local do arquivo. Recuperá-lo pelos metadados
// que o `@UseGuards` grava é o único jeito de testá-lo sem alterar código de produção,
// e tem um efeito colateral bom: se alguém REMOVER o `@UseGuards` do controller, o
// `getGuard()` não acha mais nada e o teste quebra — que é exatamente o alarme desejado.
//
// ⚠️ O valor esperado vem de `env`, não de uma constante local: `config/env` é parseado no
// import e `process.env` mexido em `beforeEach` NÃO o afeta. Fixar a string do default de
// dev faria o teste passar na máquina e falhar onde a env estivesse configurada.

// Test doubles: o `any` é deliberado. `vi.fn(async () => x)` infere assinatura VAZIA e
// tipar com a classe real obrigaria a implementar dependências que o teste não usa.
/* eslint-disable @typescript-eslint/no-explicit-any */

function getGuard(): CanActivate {
  const guards = Reflect.getMetadata('__guards__', InternalMigrateController) as
    | Array<new () => CanActivate>
    | undefined;
  expect(guards, 'InternalMigrateController perdeu o @UseGuards').toBeDefined();
  expect(guards).toHaveLength(1);
  return new guards![0]!();
}

function ctx(headers: Record<string, string>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        header: (nome: string) => headers[nome.toLowerCase()],
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('InternalMigrateController', () => {
  let controller: InternalMigrateController;
  let backfill: any;

  beforeEach(async () => {
    backfill = { execute: vi.fn().mockResolvedValue({ scanned: 0, updated: 0 }) };

    const module = await Test.createTestingModule({
      controllers: [InternalMigrateController],
      providers: [{ provide: BackfillTenantAdminsUseCase, useValue: backfill }],
    }).compile();

    controller = module.get(InternalMigrateController);
  });

  describe('migrateTenantAdmins', () => {
    it('devolve o resultado do backfill sem reembrulhar', async () => {
      const resultado = { scanned: 12, updated: 3 };
      backfill.execute.mockResolvedValue(resultado);

      await expect(controller.migrateTenantAdmins()).resolves.toBe(resultado);
    });

    it('chama o caso de uso sem argumentos (o backfill varre tudo)', async () => {
      await controller.migrateTenantAdmins();

      expect(backfill.execute).toHaveBeenCalledWith();
    });

    it('propaga a falha do backfill', async () => {
      backfill.execute.mockRejectedValue(new Error('falha no backfill'));

      await expect(controller.migrateTenantAdmins()).rejects.toThrow('falha no backfill');
    });
  });

  describe('InternalTokenGuard', () => {
    it('libera quando o header casa com o token interno', () => {
      const guard = getGuard();

      expect(guard.canActivate(ctx({ 'x-internal-token': env.INTERNAL_UPLOAD_TOKEN }))).toBe(true);
    });

    it('nega quando o header está ausente', () => {
      const guard = getGuard();

      expect(() => guard.canActivate(ctx({}))).toThrow(UnauthorizedException);
    });

    it('nega quando o header vem vazio', () => {
      const guard = getGuard();

      expect(() => guard.canActivate(ctx({ 'x-internal-token': '' }))).toThrow(
        UnauthorizedException
      );
    });

    it('nega token errado com a mensagem de token interno inválido', () => {
      const guard = getGuard();

      expect(() => guard.canActivate(ctx({ 'x-internal-token': 'token-errado' }))).toThrow(
        'token interno inválido'
      );
    });

    it('nega prefixo do token válido (comparação é de igualdade, não de prefixo)', () => {
      const guard = getGuard();
      const prefixo = env.INTERNAL_UPLOAD_TOKEN.slice(0, -1);

      expect(() => guard.canActivate(ctx({ 'x-internal-token': prefixo }))).toThrow(
        UnauthorizedException
      );
    });
  });
});
