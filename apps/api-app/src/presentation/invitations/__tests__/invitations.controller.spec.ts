import { Test } from '@nestjs/testing';
import { vi, type Mocked } from 'vitest';
import { Reflector } from '@nestjs/core';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import {
  ThrottlerGuard,
  ThrottlerModule,
  ThrottlerStorageService,
  ThrottlerException,
} from '@nestjs/throttler';
import { InvitationsController } from '../invitations.controller';
import {
  AcceptInvitationUseCase,
  GetInvitationUseCase,
} from '../../../application/invitation/accept-invitation.usecase';
import {
  InvitationInvalidError,
  InvitationSeatUnavailableError,
  WeakPasswordError,
} from '../../../domain/invitation/invitation.errors';
import { ValidationError } from '../../../domain/errors';
import { DomainError } from '../../../domain/errors/domain-error';
import { GatewayOriginGuard } from '../../../common/guards/gateway-origin.guard';
import { IS_PUBLIC_KEY } from '../../../common/public.decorator';
import { env } from '../../../config/env';

const GW = env.GATEWAY_APP_TOKEN;
const TOKEN = 'Xk3u1n0pQrStUvWxYz-_abcdefghijklmnopqrstuvwxyz012345';

function mockRequest(body: unknown = {}, headers: Record<string, string> = {}): Request {
  return { body, headers } as unknown as Request;
}

describe('InvitationsController', () => {
  let controller: InvitationsController;
  let getInvitation: Mocked<GetInvitationUseCase>;
  let acceptInvitation: Mocked<AcceptInvitationUseCase>;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      // O `ThrottlerModule` entra porque o controller declara `ThrottlerGuard`
      // em `@UseGuards`: sem ele o Nest não resolve o guard. Isso torna este
      // `compile()` uma prova do wiring — se o `ThrottlerModule.forRoot` sumir
      // do `AppModule`, o boot quebra do mesmo jeito que quebra aqui.
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])],
      controllers: [InvitationsController],
      providers: [
        { provide: GetInvitationUseCase, useValue: { execute: vi.fn() } },
        { provide: AcceptInvitationUseCase, useValue: { execute: vi.fn() } },
      ],
    }).compile();

    controller = module.get(InvitationsController);
    getInvitation = module.get(GetInvitationUseCase);
    acceptInvitation = module.get(AcceptInvitationUseCase);
  });

  describe('GET /invitations/:token', () => {
    it('devolve o preview do convite válido', async () => {
      getInvitation.execute.mockResolvedValue({
        email: 'convidado@cliente.com',
        organizationName: 'Acme',
        role: 'customer-member',
      });

      const result = await controller.validate(TOKEN);

      expect(getInvitation.execute).toHaveBeenCalledWith({ token: TOKEN });
      expect(result).toEqual({
        email: 'convidado@cliente.com',
        organizationName: 'Acme',
        role: 'customer-member',
      });
    });

    // A tela de aceite é anônima: quem chama ainda não integra a organização.
    it('o preview não carrega nada além de e-mail, organização e perfil', async () => {
      getInvitation.execute.mockResolvedValue({
        email: 'convidado@cliente.com',
        organizationName: 'Acme',
        role: 'customer-member',
      });

      const result = await controller.validate(TOKEN);

      expect(Object.keys(result).sort()).toEqual(['email', 'organizationName', 'role']);
      expect(JSON.stringify(result).toLowerCase()).not.toContain('token');
    });
  });

  // ⚠️ RN-CLA-019 — as QUATRO causas (inexistente, expirado, revogado, já
  // consumido) resolvem no MESMO status e no MESMO corpo. O status não pode
  // diferenciar o que a mensagem esconde: um 404 para "inexistente" e um 410
  // para "expirado" revelariam exatamente a distinção que a mensagem única
  // existe para apagar.
  describe('as quatro causas de convite inválido são indistinguíveis na resposta', () => {
    const CAUSAS = ['inexistente', 'expirado', 'revogado', 'já consumido'];

    it('mesmo status e mesmo corpo nas quatro', async () => {
      // Mapeado por causa para que, se um dia divergirem, a falha diga QUAL.
      const respostas = new Map<string, string>();

      for (const causa of CAUSAS) {
        getInvitation.execute.mockRejectedValueOnce(new InvitationInvalidError());
        try {
          await controller.validate(TOKEN);
          respostas.set(causa, 'NÃO RECUSOU');
        } catch (e) {
          const erro = e as DomainError;
          respostas.set(
            causa,
            JSON.stringify({ status: erro.httpStatus, code: erro.code, m: erro.message }),
          );
        }
      }

      const distintas = new Set(respostas.values());
      expect(distintas.size).toBe(1);
      expect([...distintas][0]).toContain('410');
      expect([...distintas][0]).toContain('INVITATION_INVALID');
    });

    // 410 e não 404: o recurso existiu e deixou de valer. 404 sugeriria URL
    // errada e levaria a pessoa a conferir o link em vez de pedir outro convite.
    it('o status é 410', () => {
      expect(new InvitationInvalidError().httpStatus).toBe(410);
    });

    it('a mensagem não revela a causa nem ecoa o token', () => {
      const msg = new InvitationInvalidError().message;

      expect(msg).not.toContain(TOKEN);
      for (const palavra of ['expirad', 'revogad', 'usado', 'consumid', 'existe']) {
        expect(msg.toLowerCase()).not.toContain(palavra);
      }
    });
  });

  describe('POST /invitations/:token/accept', () => {
    it('aceita e não devolve corpo algum', async () => {
      acceptInvitation.execute.mockResolvedValue({ userId: 'usr-novo' });

      const result = await controller.accept(
        TOKEN,
        mockRequest({ name: 'Ana Lima', password: 'SenhaBoa1' }),
      );

      expect(acceptInvitation.execute).toHaveBeenCalledWith({
        token: TOKEN,
        name: 'Ana Lima',
        password: 'SenhaBoa1',
      });
      // ⚠️ O `userId` NÃO sobe: não há sessão a montar (D10) e é identificador
      // interno saindo por rota anônima.
      expect(result).toBeUndefined();
    });

    it('apara o nome mas NUNCA a senha', async () => {
      acceptInvitation.execute.mockResolvedValue({ userId: 'usr-novo' });

      await controller.accept(
        TOKEN,
        mockRequest({ name: '  Ana Lima  ', password: ' SenhaBoa1 ' }),
      );

      // Aparar senha muda o segredo em silêncio: quem digitou um espaço final
      // definiria uma senha e nunca mais conseguiria entrar com ela.
      expect(acceptInvitation.execute).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Ana Lima', password: ' SenhaBoa1 ' }),
      );
    });

    it('nome ausente ou vazio é erro de entrada', async () => {
      await expect(controller.accept(TOKEN, mockRequest({ password: 'SenhaBoa1' }))).rejects.toBeInstanceOf(
        ValidationError,
      );
      await expect(
        controller.accept(TOKEN, mockRequest({ name: '   ', password: 'SenhaBoa1' })),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(acceptInvitation.execute).not.toHaveBeenCalled();
    });

    // ⚠️ A política de senha (≥8, 1 maiúscula, 1 número) vive no use case, não
    // neste schema. Se o zod também a aplicasse, a MESMA senha fraca responderia
    // 400 ou 422 conforme a ordem dos validadores.
    it('senha fraca chega ao use case e vira 422, não 400 do schema', async () => {
      acceptInvitation.execute.mockRejectedValue(new WeakPasswordError());

      const promessa = controller.accept(TOKEN, mockRequest({ name: 'Ana', password: 'fraca' }));

      await expect(promessa).rejects.toBeInstanceOf(WeakPasswordError);
      expect(acceptInvitation.execute).toHaveBeenCalled();
      expect(new WeakPasswordError().httpStatus).toBe(422);
    });

    // D11 — distinguível de propósito: o convite é legítimo e o convidado não
    // errou nada. Esconder isso o deixaria tentando de novo contra uma parede.
    it('sem assento vira 409, distinto do 410 de convite inválido', async () => {
      acceptInvitation.execute.mockRejectedValue(new InvitationSeatUnavailableError());

      await expect(
        controller.accept(TOKEN, mockRequest({ name: 'Ana', password: 'SenhaBoa1' })),
      ).rejects.toBeInstanceOf(InvitationSeatUnavailableError);
      expect(new InvitationSeatUnavailableError().httpStatus).toBe(409);
      expect(new InvitationSeatUnavailableError().httpStatus).not.toBe(
        new InvitationInvalidError().httpStatus,
      );
    });

    it('token inválido no aceite responde igual ao do GET', async () => {
      acceptInvitation.execute.mockRejectedValue(new InvitationInvalidError());

      await expect(
        controller.accept(TOKEN, mockRequest({ name: 'Ana', password: 'SenhaBoa1' })),
      ).rejects.toBeInstanceOf(InvitationInvalidError);
    });

    it('senha absurdamente longa é recusada antes de pagar argon2', async () => {
      await expect(
        controller.accept(TOKEN, mockRequest({ name: 'Ana', password: 'A1'.repeat(600) })),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(acceptInvitation.execute).not.toHaveBeenCalled();
    });
  });

  // ⚠️ O buraco que a T16 fechou: o `GatewayContextGuard` global só checa origem
  // DEPOIS do early-return de `isPublic`. Sem o `GatewayOriginGuard` declarado
  // aqui, esta rota — que escreve usuário e senha sem sessão — ficaria alcançável
  // por qualquer um que enxergasse o serviço na rede interna.
  describe('guards declarados', () => {
    function ctxComHeaders(headers: Record<string, string | undefined>): ExecutionContext {
      return {
        getHandler: () => InvitationsController.prototype.validate,
        getClass: () => InvitationsController,
        switchToHttp: () => ({ getRequest: () => ({ headers }) }),
      } as unknown as ExecutionContext;
    }

    it('o controller é @Public — não exige tenant nem roles', () => {
      expect(new Reflector().get(IS_PUBLIC_KEY, InvitationsController)).toBe(true);
    });

    it('mas exige a prova de origem do gateway: sem o header, 401', () => {
      expect(() => new GatewayOriginGuard().canActivate(ctxComHeaders({}))).toThrow(
        UnauthorizedException,
      );
    });

    it('com x-gateway-token divergente, 401', () => {
      expect(() =>
        new GatewayOriginGuard().canActivate(ctxComHeaders({ 'x-gateway-token': 'errado' })),
      ).toThrow(UnauthorizedException);
    });

    it('com o header correto, passa', () => {
      expect(new GatewayOriginGuard().canActivate(ctxComHeaders({ 'x-gateway-token': GW }))).toBe(
        true,
      );
    });

    it('os dois guards estão declarados na classe, nesta ordem', () => {
      const guards = Reflect.getMetadata('__guards__', InvitationsController) as unknown[];

      expect(guards).toEqual([GatewayOriginGuard, ThrottlerGuard]);
    });
  });

  // RN-CLA-020 / NFR-CLA-002.
  //
  // ⚠️ MEDIDO: por trás do gateway, `req.ip` é constante (o `api-app` está sem
  // `trust proxy` e só recebe tráfego do proxy), então este limite é GLOBAL por
  // rota, não por cliente. O teste abaixo usa um IP fixo justamente porque é
  // assim que a produção se comporta.
  describe('rate limit', () => {
    const LIMITE = 3;

    async function guardComLimite() {
      const guard = new ThrottlerGuard(
        [{ ttl: 60_000, limit: LIMITE }],
        new ThrottlerStorageService(),
        new Reflector(),
      );
      await guard.onModuleInit();
      return guard;
    }

    function ctxDeRequisicao(): ExecutionContext {
      const req = { ip: '10.0.0.1', ips: [], headers: {}, url: '/invitations/x' };
      const res = { header: vi.fn() };
      return {
        getHandler: () => InvitationsController.prototype.accept,
        getClass: () => InvitationsController,
        switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
      } as unknown as ExecutionContext;
    }

    it('a requisição N+1 é recusada', async () => {
      const guard = await guardComLimite();
      const ctx = ctxDeRequisicao();

      for (let i = 0; i < LIMITE; i++) {
        await expect(guard.canActivate(ctx)).resolves.toBe(true);
      }

      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ThrottlerException);
    });

    it('o limite vale para o handler de aceite, que é o que cria usuário', async () => {
      const guard = await guardComLimite();
      const ctx = ctxDeRequisicao();

      for (let i = 0; i < LIMITE; i++) await guard.canActivate(ctx);

      await expect(guard.canActivate(ctx)).rejects.toThrow();
    });
  });
});
