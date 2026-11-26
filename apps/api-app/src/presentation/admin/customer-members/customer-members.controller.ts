import { Controller, Get, Post, Patch, Delete, HttpCode, Req, Res, UseGuards, Param } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { MjvMemberAssignmentGuard } from '../../../common/guards/mjv-member-assignment.guard';
import { ManagedCustomerId } from '../../../common/decorators/managed-customer-id.decorator';
import { primaryAdminRole } from '../guards/claims.helpers';
import { ValidationError } from '../../../domain/errors';
import {
  InviteCustomerMembersUseCase,
  ListCustomerMembersUseCase,
  UpdateCustomerMemberRoleUseCase,
  RemoveCustomerMemberUseCase,
  DisableCustomerMemberUseCase,
  EnableCustomerMemberUseCase,
  UpdateCustomerMemberFeatureFlagsUseCase,
} from '../../../application/customer-member';
import {
  ListInvitationsUseCase,
  ResendInvitationUseCase,
  RevokeInvitationUseCase,
} from '../../../application/invitation/manage-invitations.usecase';
import { InviteMembersSchema } from './dto/invite-members.dto';
import { toPendingInvitationDto, type PendingInvitationDto } from './dto/pending-invitation.dto';
import { UpdateMemberRoleSchema } from './dto/update-member-role.dto';
import { UpdateFeatureFlagsSchema } from './dto/update-feature-flags.dto';

/**
 * Gestão de membros de uma organização.
 *
 * A organização vem do `@ManagedCustomerId()`, não do `@Param('customerId')`:
 * perfis MJV seguem escopando pela rota, perfis de cliente operam sempre na
 * própria organização (RN-OAM-002 / D2). O `:customerId` continua na URL porque
 * o caminho MJV depende dele — para o caller de cliente ele é inerte.
 *
 * O `@Roles` da classe é o piso; os handlers que a spec fecha a mais declaram o
 * seu (RN-OAM-009 / D3 e D4).
 *
 * "Perfis MJV escopam pela rota" vale sem ressalva só para o `mjv-admin`: o
 * `mjv-member` só alcança cliente ao qual está associado. Quem garante é o
 * `MjvMemberAssignmentGuard`, na classe para cobrir toda rota que nascer aqui
 * (SET-08 de `settings-somente-mjv-admin`); ele roda depois do `RolesGuard` e
 * não mexe nas roles de nenhum handler.
 */
@Controller('admin/customers')
@UseGuards(RolesGuard, MjvMemberAssignmentGuard)
@Roles('mjv-admin', 'mjv-member', 'customer-admin')
export class CustomerMembersController {
  constructor(
    private readonly inviteMembers: InviteCustomerMembersUseCase,
    private readonly listMembers: ListCustomerMembersUseCase,
    private readonly updateRole: UpdateCustomerMemberRoleUseCase,
    private readonly removeMember: RemoveCustomerMemberUseCase,
    private readonly disableMember: DisableCustomerMemberUseCase,
    private readonly enableMember: EnableCustomerMemberUseCase,
    private readonly updateFeatureFlags: UpdateCustomerMemberFeatureFlagsUseCase,
    private readonly listInvitations: ListInvitationsUseCase,
    private readonly resendInvitation: ResendInvitationUseCase,
    private readonly revokeInvitation: RevokeInvitationUseCase,
  ) {}

  @Get(':customerId/members')
  @HttpCode(200)
  async list(@ManagedCustomerId() customerId: string) {
    return this.listMembers.execute({ customerId });
  }

  // MGM-07 (mjv-admin-gerencia-membros-do-cliente) — mjv-member não muta
  // membros nem convites: o piso da classe o deixava passar, e para ele
  // `primaryAdminRole` devolve '' — nenhuma regra de caller rodava.
  @Roles('mjv-admin', 'customer-admin')
  @Post(':customerId/members/invite')
  async invite(
    @ManagedCustomerId() customerId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = InviteMembersSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const callerRole = primaryAdminRole((req as Request & { user?: { roles?: string[] } }).user?.roles ?? []);
    const actorName = (req as Request & { user?: { name?: string } }).user?.name;
    const results = await this.inviteMembers.execute({ customerId, members: parsed.data.members, callerRole, actorName });
    const hasErrors = results.some((r) => r.status === 'error');
    res.status(hasErrors ? 400 : 201);
    return results;
  }

  // ── Convites pendentes ────────────────────────────────────────────────────
  //
  // As três rotas usam `@ManagedCustomerId()`, nunca `@Param('customerId')`: o
  // isolamento cross-tenant sai de graça (o decorator devolve o tenant do token
  // para perfil de cliente e só honra o parâmetro para perfil MJV). Não há
  // comparação manual de tenant em lugar nenhum daqui — comparar reintroduziria
  // na superfície exatamente o identificador que o decorator tira do alcance.
  //
  // Do outro lado, `findById` do repositório também é escopado por tenant, então
  // um `:id` de outra organização resolve em "não encontrado" em vez de 403 — o
  // status não confirma que aquele convite existe em algum lugar (RN-CLA-024).

  @Get(':customerId/invitations')
  @HttpCode(200)
  async listPendingInvitations(
    @ManagedCustomerId() customerId: string,
  ): Promise<PendingInvitationDto[]> {
    const convites = await this.listInvitations.execute({ tenantId: customerId });
    return convites.map(toPendingInvitationDto);
  }

  @Post(':customerId/invitations/:invitationId/resend')
  @Roles('mjv-admin', 'customer-admin')
  @HttpCode(200)
  async resendPendingInvitation(
    @ManagedCustomerId() customerId: string,
    @Param('invitationId') invitationId: string,
    @Req() req: Request,
  ): Promise<void> {
    const actor = (req as Request & { user?: { name?: string } }).user?.name ?? 'sistema';
    await this.resendInvitation.execute({ invitationId, tenantId: customerId, actor });
  }

  @Delete(':customerId/invitations/:invitationId')
  @Roles('mjv-admin', 'customer-admin')
  @HttpCode(204)
  async revokePendingInvitation(
    @ManagedCustomerId() customerId: string,
    @Param('invitationId') invitationId: string,
    @Req() req: Request,
  ): Promise<void> {
    const actor = (req as Request & { user?: { name?: string } }).user?.name ?? 'sistema';
    await this.revokeInvitation.execute({ invitationId, tenantId: customerId, actor });
  }

  @Patch(':customerId/members/:memberId/role')
  @Roles('mjv-admin', 'customer-admin')
  @HttpCode(200)
  async updateMemberRole(
    @ManagedCustomerId() customerId: string,
    @Param('memberId') memberId: string,
    @Req() req: Request,
  ) {
    const parsed = UpdateMemberRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const callerRole = primaryAdminRole((req as Request & { user?: { roles?: string[] } }).user?.roles ?? []);
    return this.updateRole.execute({ customerId, memberId, role: parsed.data.role, callerRole });
  }

  @Delete(':customerId/members/:memberId')
  @Roles('mjv-admin', 'customer-admin')
  @HttpCode(204)
  async remove(
    @ManagedCustomerId() customerId: string,
    @Param('memberId') memberId: string,
    @Req() req: Request,
  ) {
    // A guarda de último admin ativo depende de quem chama (D1).
    const callerRole = primaryAdminRole((req as Request & { user?: { roles?: string[] } }).user?.roles ?? []);
    await this.removeMember.execute({ customerId, memberId, callerRole });
  }

  // RN-OAM-009 / D3 — desabilitar e reabilitar seguem exclusivos do mjv-admin.
  // Sem o @Roles por handler, o piso da classe deixaria o customer-admin alcançar
  // a ação que a RN-GMC-008 já reservava ao MJV.
  @Patch(':customerId/members/:memberId/disable')
  @Roles('mjv-admin')
  @HttpCode(200)
  async disable(@ManagedCustomerId() customerId: string, @Param('memberId') memberId: string) {
    return this.disableMember.execute({ customerId, memberId });
  }

  @Patch(':customerId/members/:memberId/enable')
  @Roles('mjv-admin')
  @HttpCode(200)
  async enable(@ManagedCustomerId() customerId: string, @Param('memberId') memberId: string) {
    return this.enableMember.execute({ customerId, memberId });
  }

  // D4 — flags por membro derivam do plano contratado, que o Customer Admin não
  // controla. Fica no drill-in MJV.
  @Patch(':customerId/members/:memberId/feature-flags')
  @Roles('mjv-admin', 'mjv-member')
  @HttpCode(200)
  async updateMemberFeatureFlags(
    @ManagedCustomerId() customerId: string,
    @Param('memberId') memberId: string,
    @Req() req: Request,
  ) {
    const parsed = UpdateFeatureFlagsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.updateFeatureFlags.execute({ customerId, memberId, flags: parsed.data.flags });
  }
}
