import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { EmailScenariosController, EmailMessagesController } from '../email-templates.controller';
import {
  ListScenariosUseCase,
  CreateScenarioUseCase,
  UpdateScenarioUseCase,
  DeleteScenarioUseCase,
  GetMessageUseCase,
  UpsertMessageUseCase,
  ResetMessageUseCase,
} from '../../../application/email-template';
import { ValidationError } from '../../../domain/errors';

// Os dois controllers deste arquivo validam o corpo/query com Zod ANTES de chamar o
// caso de uso. É essa fronteira que os testes abaixo travam: o que passa, o que vira
// ValidationError, e com QUE argumento o caso de uso é chamado. Sem a última parte um
// teste de controller só prova que o método não explode.
//
// Sem `supertest`: o padrão da suíte unitária deste serviço é chamar o método direto
// (ver `admin/customers/__tests__/customers.controller.spec.ts`). Os guards declarados
// por `@UseGuards` não rodam nesse caminho — a autorização de `/admin/email-*` é
// verificada à parte, pelo teste do próprio `RolesGuard`.

// Test doubles: o `any` é deliberado. `vi.fn(async () => x)` infere assinatura VAZIA e
// tipar com a classe real obrigaria a implementar dependências que o teste não usa.
/* eslint-disable @typescript-eslint/no-explicit-any */

function novoCenarioValido() {
  return {
    id: 'convite.membro',
    label: 'Convite de membro',
    section: 'notifications' as const,
    applicableProfiles: ['customer-admin' as const],
  };
}

describe('EmailScenariosController', () => {
  let controller: EmailScenariosController;
  let listScenarios: any;
  let createScenario: any;
  let updateScenario: any;
  let deleteScenario: any;

  beforeEach(async () => {
    listScenarios = { execute: vi.fn().mockResolvedValue([]) };
    createScenario = { execute: vi.fn().mockResolvedValue({ id: 'convite.membro' }) };
    updateScenario = { execute: vi.fn().mockResolvedValue(undefined) };
    deleteScenario = { execute: vi.fn().mockResolvedValue(undefined) };

    const module = await Test.createTestingModule({
      controllers: [EmailScenariosController],
      providers: [
        { provide: ListScenariosUseCase, useValue: listScenarios },
        { provide: CreateScenarioUseCase, useValue: createScenario },
        { provide: UpdateScenarioUseCase, useValue: updateScenario },
        { provide: DeleteScenarioUseCase, useValue: deleteScenario },
      ],
    }).compile();

    controller = module.get(EmailScenariosController);
  });

  describe('list', () => {
    it('devolve exatamente o que o caso de uso retorna', async () => {
      const cenarios = [{ id: 'convite.membro', label: 'Convite', paused: false }];
      listScenarios.execute.mockResolvedValue(cenarios);

      await expect(controller.list()).resolves.toBe(cenarios);
    });
  });

  describe('create', () => {
    it('repassa o corpo validado ao caso de uso e devolve o resultado', async () => {
      const body = novoCenarioValido();
      createScenario.execute.mockResolvedValue({ ...body, paused: false });

      const resultado = await controller.create({ body } as any);

      expect(createScenario.execute).toHaveBeenCalledWith(body);
      expect(resultado).toEqual({ ...body, paused: false });
    });

    it('descarta campos que não estão no schema antes de chamar o caso de uso', async () => {
      const body = { ...novoCenarioValido(), paused: true, extra: 'ignorado' };

      await controller.create({ body } as any);

      // Zod `object` faz strip: o caso de uso não pode receber `paused` nem `extra`,
      // senão o cliente decidiria estado que o schema de criação não expõe.
      expect(createScenario.execute).toHaveBeenCalledWith(novoCenarioValido());
    });

    it('rejeita id fora do padrão com ValidationError e NÃO chama o caso de uso', async () => {
      const body = { ...novoCenarioValido(), id: 'Convite Membro' };

      await expect(controller.create({ body } as any)).rejects.toBeInstanceOf(ValidationError);
      expect(createScenario.execute).not.toHaveBeenCalled();
    });

    it('propaga a mensagem da primeira issue do Zod', async () => {
      const body = { ...novoCenarioValido(), applicableProfiles: [] };

      await expect(controller.create({ body } as any)).rejects.toThrow(
        'applicableProfiles não pode ser vazio'
      );
    });

    it('rejeita corpo ausente', async () => {
      await expect(controller.create({ body: undefined } as any)).rejects.toBeInstanceOf(
        ValidationError
      );
      expect(createScenario.execute).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('combina o id da rota com o paused do corpo', async () => {
      await controller.update('convite.membro', { body: { paused: true } } as any);

      expect(updateScenario.execute).toHaveBeenCalledWith({
        id: 'convite.membro',
        paused: true,
      });
    });

    it('aceita paused=false (não confunde falso com ausente)', async () => {
      await controller.update('convite.membro', { body: { paused: false } } as any);

      expect(updateScenario.execute).toHaveBeenCalledWith({
        id: 'convite.membro',
        paused: false,
      });
    });

    it('rejeita paused não booleano sem chamar o caso de uso', async () => {
      await expect(
        controller.update('convite.membro', { body: { paused: 'sim' } } as any)
      ).rejects.toBeInstanceOf(ValidationError);
      expect(updateScenario.execute).not.toHaveBeenCalled();
    });

    it('não devolve corpo (204/200 sem payload)', async () => {
      await expect(
        controller.update('convite.membro', { body: { paused: true } } as any)
      ).resolves.toBeUndefined();
    });
  });

  describe('remove', () => {
    it('encaminha o id da rota ao caso de uso', async () => {
      await controller.remove('convite.membro');

      expect(deleteScenario.execute).toHaveBeenCalledWith({ id: 'convite.membro' });
    });

    it('propaga a falha do caso de uso em vez de engolir', async () => {
      deleteScenario.execute.mockRejectedValue(new Error('cenário em uso'));

      await expect(controller.remove('convite.membro')).rejects.toThrow('cenário em uso');
    });
  });
});

describe('EmailMessagesController', () => {
  let controller: EmailMessagesController;
  let getMessage: any;
  let upsertMessage: any;
  let resetMessage: any;

  beforeEach(async () => {
    getMessage = { execute: vi.fn().mockResolvedValue(null) };
    upsertMessage = { execute: vi.fn().mockResolvedValue(undefined) };
    resetMessage = { execute: vi.fn().mockResolvedValue(undefined) };

    const module = await Test.createTestingModule({
      controllers: [EmailMessagesController],
      providers: [
        { provide: GetMessageUseCase, useValue: getMessage },
        { provide: UpsertMessageUseCase, useValue: upsertMessage },
        { provide: ResetMessageUseCase, useValue: resetMessage },
      ],
    }).compile();

    controller = module.get(EmailMessagesController);
  });

  describe('get', () => {
    it('repassa scenario e locale ao caso de uso e devolve o resultado', async () => {
      const mensagem = { subject: 'Olá', bodyHtml: '<p>oi</p>', ctaLabel: 'Abrir' };
      getMessage.execute.mockResolvedValue(mensagem);

      const resultado = await controller.get('convite.membro', 'pt-BR');

      expect(getMessage.execute).toHaveBeenCalledWith({
        scenarioId: 'convite.membro',
        locale: 'pt-BR',
      });
      expect(resultado).toBe(mensagem);
    });

    it('exige o query param scenario', async () => {
      await expect(controller.get('', 'pt-BR')).rejects.toThrow(
        'query param "scenario" é obrigatório'
      );
      expect(getMessage.execute).not.toHaveBeenCalled();
    });

    it('exige o query param locale', async () => {
      await expect(controller.get('convite.membro', '')).rejects.toThrow(
        'query param "locale" é obrigatório'
      );
      expect(getMessage.execute).not.toHaveBeenCalled();
    });
  });

  describe('upsert', () => {
    const corpo = { subject: 'Assunto', bodyHtml: '<p>corpo</p>', ctaLabel: 'Abrir' };

    it('funde os query params com o corpo validado', async () => {
      await controller.upsert('convite.membro', 'pt-BR', { body: corpo } as any);

      expect(upsertMessage.execute).toHaveBeenCalledWith({
        scenarioId: 'convite.membro',
        locale: 'pt-BR',
        ...corpo,
      });
    });

    it('aceita ctaLabel vazio (string vazia é válida no schema)', async () => {
      await controller.upsert('convite.membro', 'pt-BR', {
        body: { ...corpo, ctaLabel: '' },
      } as any);

      expect(upsertMessage.execute).toHaveBeenCalledWith(expect.objectContaining({ ctaLabel: '' }));
    });

    it('valida os query params ANTES do corpo', async () => {
      // Corpo inválido E scenario ausente: a mensagem tem de ser a do query param,
      // provando a ordem. Se a validação do corpo viesse primeiro, o cliente receberia
      // "Dados inválidos" e não saberia que faltou o scenario.
      await expect(controller.upsert('', 'pt-BR', { body: {} } as any)).rejects.toThrow(
        'query param "scenario" é obrigatório'
      );
      expect(upsertMessage.execute).not.toHaveBeenCalled();
    });

    it('exige locale', async () => {
      await expect(controller.upsert('convite.membro', '', { body: corpo } as any)).rejects.toThrow(
        'query param "locale" é obrigatório'
      );
    });

    it('rejeita subject vazio sem chamar o caso de uso', async () => {
      await expect(
        controller.upsert('convite.membro', 'pt-BR', {
          body: { ...corpo, subject: '' },
        } as any)
      ).rejects.toBeInstanceOf(ValidationError);
      expect(upsertMessage.execute).not.toHaveBeenCalled();
    });

    it('rejeita bodyHtml ausente', async () => {
      await expect(
        controller.upsert('convite.membro', 'pt-BR', {
          body: { subject: 'Assunto', ctaLabel: 'Abrir' },
        } as any)
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe('reset', () => {
    it('encaminha scenario e locale da rota', async () => {
      await controller.reset('convite.membro', 'pt-BR');

      expect(resetMessage.execute).toHaveBeenCalledWith({
        scenarioId: 'convite.membro',
        locale: 'pt-BR',
      });
    });

    it('propaga a falha do caso de uso', async () => {
      resetMessage.execute.mockRejectedValue(new Error('sem override para resetar'));

      await expect(controller.reset('convite.membro', 'pt-BR')).rejects.toThrow(
        'sem override para resetar'
      );
    });
  });
});
