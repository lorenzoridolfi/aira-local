import { Inject, Injectable } from '@nestjs/common';
import {
  INVITATION_REPOSITORY,
  type InvitationRepository,
} from '../../domain/invitation/invitation.repository';
import {
  InvitationInvalidError,
  InvitationSeatUnavailableError,
  WeakPasswordError,
} from '../../domain/invitation/invitation.errors';
import { hashToken } from '../../domain/invitation/invitation.token';
import { validatePassword } from '../../domain/shared/password-policy';
import {
  CUSTOMER_ACCOUNT_REPOSITORY,
  type CustomerAccountRepository,
} from '../../domain/customer/customer-account.repository';
import {
  INTERNAL_AUDIT_REPOSITORY,
  type InternalAuditRepository,
} from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import { PasswordService } from '../../infrastructure/users/password.service';

/** O que a tela de aceite mostra antes de a pessoa preencher o formulário. */
export interface InvitationPreview {
  email: string;
  organizationName: string;
  role: string;
}

/**
 * Valida o token para a tela de aceite.
 *
 * Devolve o MÍNIMO que a tela precisa e nada além: nunca o `tokenHash`, nunca o
 * identificador do convite, nunca dados da organização além do nome. Quem chama
 * esta rota não tem sessão — é uma superfície pública.
 */
@Injectable()
export class GetInvitationUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitationRepo: InvitationRepository,
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY) private readonly customerRepo: CustomerAccountRepository,
  ) {}

  async execute(input: { token: string; now?: Date }): Promise<InvitationPreview> {
    const agora = input.now ?? new Date();

    const convite = await this.invitationRepo.findByTokenHash(hashToken(input.token));
    // Inexistente, expirado, revogado e consumido resolvem no MESMO erro
    // (RN-CLA-019). Note que os quatro passam por aqui indistinguíveis inclusive
    // no código — não há ramo por causa, então não há como um deles vazar por
    // descuido numa mensagem futura.
    if (!convite || !convite.isUsable(agora)) {
      throw new InvitationInvalidError();
    }

    const organizacao = await this.customerRepo.findById(convite.tenantId);
    if (!organizacao) {
      // Convite órfão: a organização sumiu (o cascade da FK deveria ter levado o
      // convite junto). Mesmo erro — o convidado não tem o que fazer com a causa.
      throw new InvitationInvalidError();
    }

    return {
      email: convite.email,
      organizationName: organizacao.name,
      role: convite.role,
    };
  }
}

export interface AcceptInvitationInput {
  token: string;
  name: string;
  password: string;
  now?: Date;
}

/**
 * O aceite: cria o usuário e grava a senha.
 *
 * **Não emite sessão** (D10) — nem token, nem cookie. A sessão vem do login
 * normal na `api-auth`, que já existe e já tem rate limit próprio. Replicar o
 * contrato de sessão numa rota pública da `api-app` seria duplicar a parte mais
 * delicada da auth pela conveniência de pular uma tela.
 */
@Injectable()
export class AcceptInvitationUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitationRepo: InvitationRepository,
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY) private readonly customerRepo: CustomerAccountRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
    private readonly passwordService: PasswordService,
  ) {}

  async execute(input: AcceptInvitationInput): Promise<{ userId: string }> {
    const agora = input.now ?? new Date();

    // ⚠️ ORDEM DELIBERADA: a senha é validada ANTES de o token ser consultado.
    //
    // Duas razões, as duas medíveis: (1) uma senha fraca não gasta tentativa de
    // token no rate limit — senão bastaria mandar senhas inválidas para descobrir
    // quantas chances restam; (2) o argon2 é caro POR CONSTRUÇÃO, e só faz
    // sentido pagar esse custo depois de o convite ter passado.
    if (!validatePassword(input.password).valid) {
      throw new WeakPasswordError();
    }

    const convite = await this.invitationRepo.findByTokenHash(hashToken(input.token));
    if (!convite || !convite.isUsable(agora)) {
      throw new InvitationInvalidError();
    }

    const organizacao = await this.customerRepo.findById(convite.tenantId);
    if (!organizacao) {
      throw new InvitationInvalidError();
    }

    const passwordHash = await this.passwordService.hash(input.password);

    const resultado = await this.invitationRepo.acceptAtomically({
      invitationId: convite.id,
      tenantId: convite.tenantId,
      name: input.name.trim(),
      passwordHash,
      seatsLimit: organizacao.toProps().seatsLimit ?? null,
      now: agora,
    });

    if (!resultado.ok) {
      await this.auditar(resultado.reason, convite.email, convite.tenantId, agora);

      if (resultado.reason === 'no-seat') {
        // Distinguível de propósito: o convite é legítimo e o convidado não errou
        // nada — a organização ficou sem licença entre o convite e o aceite (D11).
        // Esconder isso deixaria a pessoa tentando de novo contra uma parede.
        throw new InvitationSeatUnavailableError();
      }
      // 'invalid' (perdeu a corrida do CAS) e 'user-exists' viram a MESMA resposta
      // do token ruim. `user-exists` em especial NÃO pode se distinguir: revelaria
      // que aquele e-mail já tem conta na organização, para quem ainda não faz
      // parte dela.
      throw new InvitationInvalidError();
    }

    await this.auditRepo.save(
      InternalAudit.create({
        event: 'Convite aceito',
        severity: 'info',
        actor: convite.email,
        detail: `${convite.email} entrou como ${convite.role}`,
        timestamp: agora,
        tenantId: convite.tenantId,
      }),
    );

    return { userId: resultado.userId };
  }

  private async auditar(
    motivo: 'invalid' | 'no-seat' | 'user-exists',
    email: string,
    tenantId: string,
    agora: Date,
  ): Promise<void> {
    const detalhe: Record<typeof motivo, string> = {
      'no-seat': `${email}: sem licença disponível no momento do aceite`,
      'user-exists': `${email}: já existe usuário com este e-mail na organização`,
      invalid: `${email}: convite deixou de ser válido durante o aceite`,
    };

    // `warning` e não `critical`: são estados de negócio, não defeito. Mas
    // precisam ficar registrados — é por esta linha que quem administra descobre
    // por que alguém que recebeu um convite válido não conseguiu entrar (D11).
    await this.auditRepo.save(
      InternalAudit.create({
        event: 'Falha no aceite de convite',
        severity: 'warning',
        actor: email,
        detail: detalhe[motivo],
        timestamp: agora,
        tenantId,
      }),
    );
  }
}
