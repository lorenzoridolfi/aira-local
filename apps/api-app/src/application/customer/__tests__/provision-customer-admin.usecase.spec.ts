import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ProvisionCustomerAdminUseCase } from '../provision-customer-admin.usecase';
import type { UserRepository } from '../../../infrastructure/prisma/user.repository';
import type { GetMessageUseCase } from '../../email-template/get-message.usecase';
import type { IMailerService } from '../../../infrastructure/mailer/ses-mailer.service';
import type { IUserProvisionPort } from '../../ports/user-provision.port';

// Este caso de uso tem TRÊS decisões que só se enxergam aqui, e todas custam caro quando
// erram:
//
//  1. o e-mail de boas-vindas só sai para usuário NOVO. Reprovisionar um admin existente
//     não pode reenviar senha temporária;
//  2. a falha do e-mail é engolida de propósito — o provisionamento já aconteceu no
//     Keycloak e no banco, e devolver erro faria o chamador achar que nada foi criado;
//  3. a senha temporária e o link de redefinição entram no corpo por substituição de
//     placeholder. Se o template não os declarar, eles simplesmente não vão — e nunca
//     podem aparecer no retorno do caso de uso.

/* eslint-disable @typescript-eslint/no-explicit-any */

const ENTRADA = {
  customerId: 'tenant-1',
  tenantName: 'Acme',
  email: 'ana@acme.com',
  name: 'Ana Silva',
};

const TEMPLATE = {
  subject: 'Bem-vinda, {{nome_admin}}, à {{nome_cliente}}',
  bodyHtml:
    '<p>Olá {{nome_admin}} da {{nome_cliente}}. Senha: {{senha_temporaria}}. ' +
    'Link: {{link_redefinir_senha}}</p>',
};

describe('ProvisionCustomerAdminUseCase', () => {
  let provisionPort: any;
  let userRepo: any;
  let getMessage: any;
  let mailer: any;
  let usecase: ProvisionCustomerAdminUseCase;

  beforeEach(() => {
    provisionPort = {
      provisionAdminUser: vi.fn().mockResolvedValue({
        provisioned: true,
        keycloakId: 'kc-1',
        tempPassword: 'Senha-Temp-123',
        resetLink: 'https://app/redefinir?t=abc',
      }),
    };
    userRepo = {
      createForTenant: vi.fn().mockResolvedValue({ record: { id: 'user-1' }, isNew: true }),
    };
    getMessage = { execute: vi.fn().mockResolvedValue(TEMPLATE) };
    mailer = { sendWelcomeEmail: vi.fn().mockResolvedValue(undefined) };

    usecase = new ProvisionCustomerAdminUseCase(
      provisionPort as IUserProvisionPort,
      userRepo as UserRepository,
      getMessage as GetMessageUseCase,
      mailer as IMailerService
    );
  });

  describe('provisionamento', () => {
    it('provisiona no Keycloak com o papel de customer-admin', async () => {
      await usecase.execute(ENTRADA);

      expect(provisionPort.provisionAdminUser).toHaveBeenCalledWith(
        'ana@acme.com',
        'Ana Silva',
        'customer-admin'
      );
    });

    it('grava o usuário no tenant com o keycloakId recém-criado', async () => {
      await usecase.execute(ENTRADA);

      expect(userRepo.createForTenant).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        keycloakId: 'kc-1',
        email: 'ana@acme.com',
        name: 'Ana Silva',
        role: 'customer-admin',
      });
    });

    it('devolve status created para usuário novo', async () => {
      await expect(usecase.execute(ENTRADA)).resolves.toEqual({
        keycloakId: 'kc-1',
        userId: 'user-1',
        status: 'created',
      });
    });

    it('devolve status existing quando o repositório diz que já havia usuário', async () => {
      userRepo.createForTenant.mockResolvedValue({ record: { id: 'user-9' }, isNew: false });

      await expect(usecase.execute(ENTRADA)).resolves.toMatchObject({ status: 'existing' });
    });

    it('NUNCA devolve a senha temporária nem o link no retorno', async () => {
      const saida = await usecase.execute(ENTRADA);

      expect(JSON.stringify(saida)).not.toContain('Senha-Temp-123');
      expect(JSON.stringify(saida)).not.toContain('redefinir');
    });
  });

  describe('e-mail de boas-vindas', () => {
    it('busca o template do cenário de convite em pt-BR', async () => {
      await usecase.execute(ENTRADA);

      expect(getMessage.execute).toHaveBeenCalledWith({
        scenarioId: 'onboarding.invite.customer_admin',
        locale: 'pt-BR',
      });
    });

    it('substitui nome do admin e do cliente no assunto', async () => {
      await usecase.execute(ENTRADA);

      expect(mailer.sendWelcomeEmail.mock.calls[0][0].subject).toBe('Bem-vinda, Ana Silva, à Acme');
    });

    it('injeta senha temporária e link de redefinição no corpo', async () => {
      await usecase.execute(ENTRADA);

      const { bodyHtml } = mailer.sendWelcomeEmail.mock.calls[0][0];
      expect(bodyHtml).toContain('Senha-Temp-123');
      expect(bodyHtml).toContain('https://app/redefinir?t=abc');
      expect(bodyHtml).not.toContain('{{');
    });

    it('envia para o e-mail do admin provisionado', async () => {
      await usecase.execute(ENTRADA);

      expect(mailer.sendWelcomeEmail.mock.calls[0][0].to).toBe('ana@acme.com');
    });

    it('NÃO envia e-mail quando o usuário já existia', async () => {
      userRepo.createForTenant.mockResolvedValue({ record: { id: 'user-9' }, isNew: false });

      await usecase.execute(ENTRADA);

      expect(mailer.sendWelcomeEmail).not.toHaveBeenCalled();
      expect(getMessage.execute).not.toHaveBeenCalled();
    });

    it('NÃO envia e-mail quando skipEmail é true', async () => {
      await usecase.execute({ ...ENTRADA, skipEmail: true });

      expect(mailer.sendWelcomeEmail).not.toHaveBeenCalled();
    });

    it('substitui TODAS as ocorrências do mesmo placeholder', async () => {
      getMessage.execute.mockResolvedValue({
        subject: '{{nome_admin}} e {{nome_admin}}',
        bodyHtml: '{{nome_cliente}} / {{nome_cliente}}',
      });

      await usecase.execute(ENTRADA);

      const { subject, bodyHtml } = mailer.sendWelcomeEmail.mock.calls[0][0];
      expect(subject).toBe('Ana Silva e Ana Silva');
      expect(bodyHtml).toBe('Acme / Acme');
    });
  });

  describe('falha do e-mail não derruba o provisionamento', () => {
    it('devolve created mesmo quando o mailer estoura', async () => {
      mailer.sendWelcomeEmail.mockRejectedValue(new Error('SES indisponível'));

      await expect(usecase.execute(ENTRADA)).resolves.toMatchObject({
        status: 'created',
        userId: 'user-1',
      });
    });

    it('devolve created mesmo quando o template não existe', async () => {
      getMessage.execute.mockRejectedValue(new Error('cenário não encontrado'));

      await expect(usecase.execute(ENTRADA)).resolves.toMatchObject({ status: 'created' });
      expect(mailer.sendWelcomeEmail).not.toHaveBeenCalled();
    });
  });

  // CPI-10 — antes, provedor fora do ar derrubava a criação do cliente inteira.
  describe('sem provedor de identidade', () => {
    beforeEach(() => {
      provisionPort.provisionAdminUser.mockResolvedValue({
        provisioned: false,
        reason: 'provider-unavailable',
      });
      vi.spyOn(usecase['logger'], 'warn').mockImplementation(() => undefined);
    });

    it('cria o admin com keycloakId null, sem lançar', async () => {
      const out = await usecase.execute(ENTRADA);

      expect(out).toEqual({ keycloakId: null, userId: 'user-1', status: 'created' });
      expect(userRepo.createForTenant).toHaveBeenCalledWith(
        expect.objectContaining({ keycloakId: null, role: 'customer-admin' }),
      );
    });

    it('não envia e-mail de boas-vindas — não há senha temporária para comunicar', async () => {
      await usecase.execute(ENTRADA);

      expect(mailer.sendWelcomeEmail).not.toHaveBeenCalled();
    });
  });

  describe('falhas que DEVEM derrubar', () => {
    it('propaga erro inesperado do provisionamento sem gravar no banco', async () => {
      provisionPort.provisionAdminUser.mockRejectedValue(
        new Error('Provisionamento de identidade respondeu de forma inesperada'),
      );

      await expect(usecase.execute(ENTRADA)).rejects.toThrow(
        'Provisionamento de identidade respondeu de forma inesperada',
      );
      expect(userRepo.createForTenant).not.toHaveBeenCalled();
    });

    it('propaga a falha do banco sem mandar e-mail', async () => {
      userRepo.createForTenant.mockRejectedValue(new Error('unique violation'));

      await expect(usecase.execute(ENTRADA)).rejects.toThrow('unique violation');
      expect(mailer.sendWelcomeEmail).not.toHaveBeenCalled();
    });
  });
});
