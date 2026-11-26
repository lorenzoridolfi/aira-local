import { Test } from '@nestjs/testing';
import { describe, it, expect, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { AppController } from './app.controller';
import { PrismaService } from './infrastructure/prisma/prisma.service';

// A diferença entre `/health` e `/health/ready` é o que decide se o ECS mantém a task no
// alvo do ALB: `health` é liveness (só diz que o processo responde) e `ready` toca o banco.
// Confundir os dois faz uma task com banco fora seguir recebendo tráfego, então os testes
// abaixo travam justamente o que os separa.

// Test double: o `any` é deliberado. Tipar com o `PrismaService` real obrigaria a
// implementar o cliente inteiro para usar um método.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let queryRaw: any;

describe('AppController', () => {
  let controller: AppController;

  beforeEach(async () => {
    queryRaw = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    const moduleRef = await Test.createTestingModule({
      controllers: [AppController],
      providers: [{ provide: PrismaService, useValue: { $queryRaw: queryRaw } }],
    }).compile();
    controller = moduleRef.get(AppController);
  });

  it('GET /health retorna service=api-app e status=ok', () => {
    const res = controller.health();
    expect(res.service).toBe('api-app');
    expect(res.status).toBe('ok');
    expect(typeof res.timestamp).toBe('string');
  });

  it('GET /health NÃO toca o banco — é liveness, não readiness', () => {
    controller.health();

    expect(queryRaw).not.toHaveBeenCalled();
  });

  describe('GET /health/ready', () => {
    it('retorna status ok e db ok quando a consulta responde', async () => {
      const res = await controller.ready();

      expect(res.status).toBe('ok');
      expect(res.checks.db).toBe('ok');
      expect(res.service).toBe('api-app');
      expect(typeof res.timestamp).toBe('string');
    });

    it('consulta o banco de verdade antes de responder', async () => {
      await controller.ready();

      expect(queryRaw).toHaveBeenCalledTimes(1);
    });

    it('lança 503 quando a consulta ao banco falha', async () => {
      queryRaw.mockRejectedValue(new Error('connection refused'));

      await expect(controller.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('o corpo do 503 traz o diagnóstico db=down, não só o código', async () => {
      // O ALB só olha o status, mas quem depura precisa saber QUAL check caiu — e o
      // contrato de ReadinessStatus promete esse corpo.
      queryRaw.mockRejectedValue(new Error('connection refused'));

      await expect(controller.ready()).rejects.toMatchObject({
        response: { status: 'down', checks: { db: 'down' } },
      });
    });

    it('não deixa a falha do banco vazar como erro cru do Prisma', async () => {
      queryRaw.mockRejectedValue(new Error('P1001: Can not reach database server'));

      await expect(controller.ready()).rejects.not.toThrow('P1001');
    });
  });
});
