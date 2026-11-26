import { Controller, Get, HttpCode, Param, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { TenantId } from '../../../common/decorators/tenant-id.decorator';
import { GetOrganizationOverviewUseCase } from '../../../application/organization/get-organization-overview.usecase';
import { ListInvitationsUseCase } from '../../../application/invitation/manage-invitations.usecase';
import { UpdateCustomerMemberFeatureFlagsUseCase } from '../../../application/customer-member';
import { ValidationError } from '../../../domain/errors';
import { UpdateFeatureFlagsSchema } from '../customer-members/dto/update-feature-flags.dto';
import type { OrganizationOverviewDto } from './dto/organization-overview.dto';
import {
  toPendingInvitationDto,
  type PendingInvitationDto,
} from '../customer-members/dto/pending-invitation.dto';

/**
 * Superfície da PRÓPRIA organização — a que o Customer Admin consome.
 *
 * Não existe parâmetro de organização, em path nem em query: a conta é sempre a
 * do token (RN-OAM-002). Isso é o ponto do controller separado, e não afrouxar o
 * `@Roles` de `GET /admin/customers/:customerId/overview`: aquele handler
 * devolve `mrrBrl`, `marginBrl` e `aiCostBrl`, e reintroduziria exatamente o
 * parâmetro de rota que o `@ManagedCustomerId()` tira do alcance do cliente.
 *
 * Sem `mjv-member` (SET-09 de `settings-somente-mjv-admin`): a organização é a do
 * token, e para ele seria a própria MJV. A Visão geral do mjv-member é a do
 * cliente selecionado, pelo `GET /admin/customers/:customerId/overview`.
 */
@Controller('admin/organization')
@UseGuards(RolesGuard)
@Roles('mjv-admin', 'customer-admin')
export class OrganizationController {
  constructor(
    private readonly getOverview: GetOrganizationOverviewUseCase,
    private readonly listInvitations: ListInvitationsUseCase,
    private readonly updateFeatureFlags: UpdateCustomerMemberFeatureFlagsUseCase,
  ) {}

  @Get('overview')
  @HttpCode(200)
  async overview(@TenantId() organizationId: string): Promise<OrganizationOverviewDto> {
    return this.getOverview.execute({ organizationId });
  }

  /**
   * Convites pendentes da própria organização (D12 — a seção existe nas duas
   * telas, esta e o drill-in MJV).
   *
   * Só listagem. Reenviar e revogar moram no `CustomerMembersController`, que
   * atende os dois perfis pelo `@ManagedCustomerId()` — para um caller de
   * cliente o `:customerId` da URL é inerte e o tenant vem do token.
   *
   * ⚠️ Consequência para o front: o Customer Admin lista por aqui e age por lá,
   * precisando preencher um segmento `:customerId` que, para ele, não significa
   * nada. Se isso incomodar quando as telas forem montadas (T26/T27), a saída é
   * espelhar as duas ações aqui — **nunca** passar a ler o `:customerId` da URL
   * no caminho de cliente.
   */
  @Get('invitations')
  @HttpCode(200)
  async invitations(@TenantId() organizationId: string): Promise<PendingInvitationDto[]> {
    const convites = await this.listInvitations.execute({ tenantId: organizationId });
    return convites.map(toPendingInvitationDto);
  }

  /**
   * Flags de um membro da PRÓPRIA organização.
   *
   * Supera o D4 de `org-access-management`, que fechou a matriz ao Customer
   * Admin com este racional: *"flags por membro derivam do plano contratado,
   * que o Customer Admin não controla. Expor o toggle sem expor o plano produz
   * uma tela onde o usuário desliga o que não consegue religar."* Desde a spec
   * `ferramentas-so-no-tenant` (30/09/2026) o plano não carrega ferramenta nem
   * é teto: toda tool da matriz é religável pelo próprio Customer Admin, e a
   * premissa do D4 não vale.
   *
   * ⚠️ O `PATCH /admin/customers/:customerId/members/:memberId/feature-flags`
   * continua `@Roles('mjv-admin', 'mjv-member')`. O Customer Admin NÃO ganhou
   * acesso àquele handler: ganhou um que não tem o segmento `:customerId`. O
   * tenant é sempre o do token (RN-OAM-002), como no resto deste controller.
   */
  @Patch('members/:memberId/feature-flags')
  @HttpCode(200)
  async updateMemberFeatureFlags(
    @TenantId() organizationId: string,
    @Param('memberId') memberId: string,
    @Req() req: Request,
  ) {
    const parsed = UpdateFeatureFlagsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.updateFeatureFlags.execute({
      customerId: organizationId,
      memberId,
      flags: parsed.data.flags,
    });
  }
}
