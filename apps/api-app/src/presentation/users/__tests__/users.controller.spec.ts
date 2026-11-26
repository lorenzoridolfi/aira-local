import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { UsersController } from '../users.controller';
import { ProvisionUserUseCase } from '../../../application/use-cases/provision-user.use-case';
import { VerifyCredentialsUseCase } from '../../../application/use-cases/verify-credentials.use-case';
import { FindUserByEmailUseCase } from '../../../application/use-cases/find-user-by-email.use-case';
import { ValidationError } from '../../../domain/errors';
import { UserRepository } from '../../../infrastructure/prisma/user.repository';

// `/internal/users` é a superfície que o api-auth consome. Ela é `@Public()` — não passa
// por RolesGuard — então a única defesa é a checagem de entrada do próprio controller, e
// é ela que estes testes travam.
//
// ⚠️ `verify` normaliza tipos ANTES de validar: qualquer campo que não seja `string` vira
// string vazia. Isso importa porque um cliente mandando `password: { $ne: null }` (o
// clássico de injeção em body JSON) tem de cair em ValidationError, não descer para o
// caso de uso. Há teste dedicado a esse caminho.

// Test doubles: o `any` é deliberado. `vi.fn(async () => x)` infere assinatura VAZIA e
// tipar com a classe real obrigaria a implementar dependências que o teste não usa.
/* eslint-disable @typescript-eslint/no-explicit-any */

describe('UsersController', () => {
  let controller: UsersController;
  let provisionUser: any;
  let verifyCredentials: any;
  let findUserByEmail: any;
  let users: any;

  beforeEach(async () => {
    provisionUser = { execute: vi.fn().mockResolvedValue({ id: 'u-1' }) };
    verifyCredentials = { execute: vi.fn().mockResolvedValue({ valid: false }) };
    findUserByEmail = { execute: vi.fn().mockResolvedValue({ id: 'u-1' }) };
    users = { touchLastAccess: vi.fn().mockResolvedValue(undefined) };

    const module = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: ProvisionUserUseCase, useValue: provisionUser },
        { provide: VerifyCredentialsUseCase, useValue: verifyCredentials },
        { provide: FindUserByEmailUseCase, useValue: findUserByEmail },
        { provide: UserRepository, useValue: users },
      ],
    }).compile();

    controller = module.get(UsersController);
  });

  describe('provision', () => {
    it('repassa o corpo inteiro ao caso de uso e devolve o resultado', async () => {
      const body = {
        keycloakId: 'kc-1',
        email: 'a@acme.com',
        name: 'Ana',
        appRole: 'customer-admin',
      };
      provisionUser.execute.mockResolvedValue({ id: 'u-1', ...body });

      const resultado = await controller.provision(body);

      expect(provisionUser.execute).toHaveBeenCalledWith(body);
      expect(resultado).toEqual({ id: 'u-1', ...body });
    });

    it('aceita corpo sem appRole (campo opcional)', async () => {
      const body = { keycloakId: 'kc-1', email: 'a@acme.com', name: 'Ana' };

      await controller.provision(body);

      expect(provisionUser.execute).toHaveBeenCalledWith(body);
    });

    it('repassa avatarUrl https e descarta o que não for https', async () => {
      const base = { keycloakId: 'kc-1', email: 'a@acme.com', name: 'Ana' };

      await controller.provision({ ...base, avatarUrl: 'https://lh3.googleusercontent.com/a/foto' });
      await controller.provision({ ...base, avatarUrl: 'javascript:alert(1)' });

      expect(provisionUser.execute.mock.calls[0][0].avatarUrl).toBe(
        'https://lh3.googleusercontent.com/a/foto'
      );
      expect(provisionUser.execute.mock.calls[1][0].avatarUrl).toBeUndefined();
    });

    it('propaga a falha do caso de uso', async () => {
      provisionUser.execute.mockRejectedValue(new Error('keycloakId duplicado'));

      await expect(
        controller.provision({ keycloakId: 'kc-1', email: 'a@acme.com', name: 'Ana' })
      ).rejects.toThrow('keycloakId duplicado');
    });
  });

  describe('verify', () => {
    it('encaminha email, senha e tenant como argumentos posicionais', async () => {
      verifyCredentials.execute.mockResolvedValue({ valid: true, user: { id: 'u-1' } });

      const resultado = await controller.verify({
        email: 'a@acme.com',
        password: 'senha-forte',
        tenantId: 'tenant-1',
      });

      expect(verifyCredentials.execute).toHaveBeenCalledWith(
        'a@acme.com',
        'senha-forte',
        'tenant-1'
      );
      expect(resultado).toEqual({ valid: true, user: { id: 'u-1' } });
    });

    it('passa tenantId undefined quando o campo não vem', async () => {
      await controller.verify({ email: 'a@acme.com', password: 'senha-forte' });

      expect(verifyCredentials.execute).toHaveBeenCalledWith(
        'a@acme.com',
        'senha-forte',
        undefined
      );
    });

    it('trata tenantId vazio como ausente, não como tenant ""', async () => {
      await controller.verify({
        email: 'a@acme.com',
        password: 'senha-forte',
        tenantId: '',
      });

      expect(verifyCredentials.execute).toHaveBeenCalledWith(
        'a@acme.com',
        'senha-forte',
        undefined
      );
    });

    it('trata tenantId não-string como ausente', async () => {
      await controller.verify({
        email: 'a@acme.com',
        password: 'senha-forte',
        tenantId: { toString: () => 'tenant-1' },
      });

      expect(verifyCredentials.execute).toHaveBeenCalledWith(
        'a@acme.com',
        'senha-forte',
        undefined
      );
    });

    it('rejeita email ausente sem chamar o caso de uso', () => {
      expect(() => controller.verify({ password: 'senha-forte' })).toThrow(ValidationError);
      expect(verifyCredentials.execute).not.toHaveBeenCalled();
    });

    it('rejeita password ausente sem chamar o caso de uso', () => {
      expect(() => controller.verify({ email: 'a@acme.com' })).toThrow(
        'email e password são obrigatórios'
      );
      expect(verifyCredentials.execute).not.toHaveBeenCalled();
    });

    it('rejeita password não-string: objeto não vira credencial', () => {
      // Body JSON com `password: { $ne: null }` — se o controller repassasse o objeto
      // cru, a comparação de hash receberia algo que não é senha.
      expect(() => controller.verify({ email: 'a@acme.com', password: { $ne: null } })).toThrow(
        ValidationError
      );
      expect(verifyCredentials.execute).not.toHaveBeenCalled();
    });

    it('rejeita email não-string', () => {
      expect(() => controller.verify({ email: 123, password: 'senha-forte' })).toThrow(
        ValidationError
      );
    });

    it('rejeita corpo vazio', () => {
      expect(() => controller.verify({})).toThrow(ValidationError);
    });
  });

  describe('byEmail', () => {
    it('encaminha email e tenantId ao caso de uso', async () => {
      const usuario = { id: 'u-1', email: 'a@acme.com' };
      findUserByEmail.execute.mockResolvedValue(usuario);

      const resultado = await controller.byEmail('a@acme.com', 'tenant-1');

      expect(findUserByEmail.execute).toHaveBeenCalledWith('a@acme.com', 'tenant-1');
      expect(resultado).toBe(usuario);
    });

    it('normaliza tenantId vazio para undefined', async () => {
      await controller.byEmail('a@acme.com', '');

      expect(findUserByEmail.execute).toHaveBeenCalledWith('a@acme.com', undefined);
    });

    it('chama sem tenantId quando o query param não vem', async () => {
      await controller.byEmail('a@acme.com');

      expect(findUserByEmail.execute).toHaveBeenCalledWith('a@acme.com', undefined);
    });

    it('rejeita email ausente sem chamar o caso de uso', () => {
      expect(() => controller.byEmail()).toThrow('email é obrigatório');
      expect(findUserByEmail.execute).not.toHaveBeenCalled();
    });

    it('rejeita email vazio', () => {
      expect(() => controller.byEmail('')).toThrow(ValidationError);
      expect(findUserByEmail.execute).not.toHaveBeenCalled();
    });
  });

  describe('touchAccess', () => {
    it('carimba o último acesso do usuário pelo id', async () => {
      await controller.touchAccess('11111111-1111-4111-8111-111111111111');

      expect(users.touchLastAccess).toHaveBeenCalledWith(
        '11111111-1111-4111-8111-111111111111',
        undefined,
      );
    });

    it('repassa avatarUrl https do corpo (login Google)', async () => {
      const avatarUrl = 'https://lh3.googleusercontent.com/a/foto';
      await controller.touchAccess('11111111-1111-4111-8111-111111111111', { avatarUrl });

      expect(users.touchLastAccess).toHaveBeenCalledWith(
        '11111111-1111-4111-8111-111111111111',
        avatarUrl,
      );
    });

    it.each([
      ['http', 'http://lh3.googleusercontent.com/a/foto'],
      ['javascript:', 'javascript:alert(1)'],
      ['não-string', 42],
      ['longa demais', `https://x.com/${'a'.repeat(2048)}`],
    ])('ignora avatarUrl inválido (%s)', async (_caso, avatarUrl) => {
      await controller.touchAccess('11111111-1111-4111-8111-111111111111', { avatarUrl });

      expect(users.touchLastAccess).toHaveBeenCalledWith(
        '11111111-1111-4111-8111-111111111111',
        undefined,
      );
    });
  });
});
