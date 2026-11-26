import { Inject, Injectable, Logger } from '@nestjs/common';
import { USER_PROVISION_PORT, type IUserProvisionPort } from '../ports/user-provision.port';
import { UserRepository } from '../../infrastructure/prisma/user.repository';
import { GetMessageUseCase } from '../email-template/get-message.usecase';
import { MAILER_SERVICE, type IMailerService } from '../../infrastructure/mailer/ses-mailer.service';

export interface ProvisionCustomerAdminInput {
  customerId: string;
  tenantName: string;
  email: string;
  name: string;
  skipEmail?: boolean;
}

export interface ProvisionCustomerAdminOutput {
  /** `null` quando não havia provedor de identidade para provisionar a conta. */
  keycloakId: string | null;
  userId: string;
  status: 'created' | 'existing';
}

const WELCOME_SCENARIO = 'onboarding.invite.customer_admin';
const WELCOME_LOCALE = 'pt-BR';

@Injectable()
export class ProvisionCustomerAdminUseCase {
  private readonly logger = new Logger(ProvisionCustomerAdminUseCase.name);

  constructor(
    @Inject(USER_PROVISION_PORT) private readonly provisionPort: IUserProvisionPort,
    private readonly userRepo: UserRepository,
    private readonly getMessage: GetMessageUseCase,
    @Inject(MAILER_SERVICE) private readonly mailer: IMailerService,
  ) {}

  async execute(input: ProvisionCustomerAdminInput): Promise<ProvisionCustomerAdminOutput> {
    const provision = await this.provisionPort.provisionAdminUser(
      input.email,
      input.name,
      'customer-admin',
    );

    // Sem provedor de identidade o admin é criado assim mesmo: a api-app é a fonte de
    // verdade de usuários, e travar a criação do cliente por uma dependência que a
    // plataforma não tem mais seria pior do que criar o admin sem `keycloakId`.
    const keycloakId = provision.provisioned ? provision.keycloakId : null;

    const { record, isNew } = await this.userRepo.createForTenant({
      tenantId: input.customerId,
      keycloakId,
      email: input.email,
      name: input.name,
      role: 'customer-admin',
    });

    if (isNew && !input.skipEmail && provision.provisioned) {
      // Sem senha temporária nem link de redefinição não há o que comunicar.
      await this.sendWelcomeEmail(input, provision.tempPassword, provision.resetLink);
    } else if (isNew && !input.skipEmail) {
      this.logger.warn({
        event: 'provision-welcome-email.skipped',
        email: input.email,
        customerId: input.customerId,
        reason: 'sem provedor de identidade — sem senha temporária para enviar',
      });
    }

    return { keycloakId, userId: record.id, status: isNew ? 'created' : 'existing' };
  }

  private async sendWelcomeEmail(
    input: ProvisionCustomerAdminInput,
    tempPassword: string,
    resetLink: string,
  ): Promise<void> {
    try {
      const template = await this.getMessage.execute({
        scenarioId: WELCOME_SCENARIO,
        locale: WELCOME_LOCALE,
      });

      const subject = template.subject
        .replaceAll('{{nome_admin}}', input.name)
        .replaceAll('{{nome_cliente}}', input.tenantName);

      const bodyHtml = template.bodyHtml
        .replaceAll('{{nome_admin}}', input.name)
        .replaceAll('{{nome_cliente}}', input.tenantName)
        .replaceAll('{{senha_temporaria}}', tempPassword)
        .replaceAll('{{link_redefinir_senha}}', resetLink);

      await this.mailer.sendWelcomeEmail({ to: input.email, subject, bodyHtml });
    } catch (err) {
      this.logger.error({
        event: 'provision-welcome-email.failed',
        email: input.email,
        customerId: input.customerId,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
