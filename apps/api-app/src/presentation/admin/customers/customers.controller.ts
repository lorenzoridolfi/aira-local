import { Controller, Get, Post, Patch, Delete, HttpCode, Req, UseGuards, Param, Query, Logger, Headers } from '@nestjs/common';

import type { Request } from 'express';
import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { MjvMemberAssignmentGuard } from '../../../common/guards/mjv-member-assignment.guard';
import { CreateCustomerUseCase } from '../../../application/customer/create-customer.usecase';
import { ListCustomersUseCase } from '../../../application/customer/list-customers.usecase';
import { AssignPlanUseCase } from '../../../application/customer/assign-plan.usecase';
import { DisableCustomerUseCase } from '../../../application/customer/disable-customer.usecase';
import { EnableCustomerUseCase } from '../../../application/customer/enable-customer.usecase';
import { DeleteCustomerUseCase } from '../../../application/customer/delete-customer.usecase';
import { UpdateCustomerUseCase } from '../../../application/customer/update-customer.usecase';
import { UpdateTenantToolsUseCase } from '../../../application/customer/update-tenant-tools.usecase';
import { UpdateTenantCapacityUseCase } from '../../../application/customer/update-tenant-capacity.usecase';
import { ListTenantUsageUseCase } from '../../../application/tenant-usage/list-tenant-usage.usecase';
import { GetCustomerOverviewUseCase } from '../../../application/customer/get-customer-overview.usecase';
import { GetCustomerUsageHistoryUseCase } from '../../../application/customer/get-customer-usage-history.usecase';
import { ProvisionCustomerAdminUseCase } from '../../../application/customer/provision-customer-admin.usecase';
import { CreateCustomerSchema } from './dto/create-customer.dto';
import { AssignPlanSchema } from './dto/assign-plan.dto';
import { UpdateCustomerSchema } from './dto/update-customer.dto';
import { UpdateTenantToolsSchema } from './dto/update-tenant-tools.dto';
import { UpdateTenantCapacitySchema } from './dto/update-tenant-capacity.dto';
import { ListTenantUsageSchema } from './dto/list-tenant-usage.dto';
import { ListCustomerAuditSchema } from './dto/list-customer-audit.dto';
import { GetCustomerAuditUseCase } from '../../../application/customer/get-customer-audit.usecase';
import { ValidationError } from '../../../domain/errors';
import { SERVICE_UNSTABLE_MESSAGE } from '../../../common/service-messages';

@Controller('admin/customers')
@UseGuards(RolesGuard)
export class CustomersController {
  private readonly logger = new Logger(CustomersController.name);

  constructor(
    private readonly createCustomer: CreateCustomerUseCase,
    private readonly listCustomers: ListCustomersUseCase,
    private readonly assignPlan: AssignPlanUseCase,
    private readonly disableCustomer: DisableCustomerUseCase,
    private readonly enableCustomer: EnableCustomerUseCase,
    private readonly deleteCustomer: DeleteCustomerUseCase,
    private readonly updateCustomer: UpdateCustomerUseCase,
    private readonly updateTenantTools: UpdateTenantToolsUseCase,
    private readonly listTenantUsage: ListTenantUsageUseCase,
    private readonly getOverview: GetCustomerOverviewUseCase,
    private readonly provisionAdmin: ProvisionCustomerAdminUseCase,
    private readonly getCustomerAudit: GetCustomerAuditUseCase,
    private readonly updateTenantCapacity: UpdateTenantCapacityUseCase,
    private readonly getUsageHistory: GetCustomerUsageHistoryUseCase,
  ) {}

  // `mjv-member` recebe só os clientes atribuídos a ele — o `x-user-sub` é
  // re-derivado do JWT pelo gateway, então identifica quem pede.
  @Get()
  @Roles('mjv-admin', 'mjv-member')
  @HttpCode(200)
  async list(@Req() req: Request, @Headers('x-user-sub') userSub?: string) {
    const roles = (req as Request & { user?: { roles?: string[] } }).user?.roles;
    return this.listCustomers.execute({ roles, userId: userSub });
  }

  // Monitoramento de uso por cliente (tab=usage). Paginado 10/página.
  // Filtros status/search são reais; onlyIssues/sort operam sobre campos @mock.
  @Get('usage')
  @Roles('mjv-admin')
  @HttpCode(200)
  async usage(@Query() query: Record<string, string>) {
    const parsed = ListTenantUsageSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }
    return this.listTenantUsage.execute(parsed.data);
  }

  // SET-07b — o `mjv-member` segue lendo a Visão geral, mas só de cliente ao
  // qual está associado: sem o `MjvMemberAssignmentGuard`, trocar o
  // `:customerId` da URL abria qualquer cliente (IDOR). O `@UseGuards` do
  // método roda DEPOIS do `RolesGuard` da classe.
  @Get(':customerId/overview')
  @Roles('mjv-admin', 'mjv-member')
  @UseGuards(MjvMemberAssignmentGuard)
  @HttpCode(200)
  async overview(@Param('customerId') customerId: string) {
    return this.getOverview.execute({ customerId });
  }

  // Seção "Consumo" do drill-in `/settings/tenant/:id`: 6 meses de consumo REAL
  // do cliente. Só o mjv-admin — o drill-in é dele e o mjv-member já não via a
  // seção (`hideUsage`).
  @Get(':customerId/usage-history')
  @Roles('mjv-admin')
  @HttpCode(200)
  async usageHistory(@Param('customerId') customerId: string) {
    return this.getUsageHistory.execute({ customerId });
  }

  // SET-07 — só o drill-in `/settings/tenant/:id` consome a auditoria, e o
  // drill-in passou a ser exclusivo do mjv-admin.
  @Get(':customerId/audit-events')
  @Roles('mjv-admin')
  @HttpCode(200)
  async auditEvents(
    @Param('customerId') customerId: string,
    @Query() query: Record<string, string>,
  ) {
    const parsed = ListCustomerAuditSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }
    return this.getCustomerAudit.execute({ customerId, ...parsed.data });
  }

  @Post()
  @Roles('mjv-admin')
  @HttpCode(201)
  async create(@Req() req: Request) {
    const parsed = CreateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    const { name, firstAdminEmail, firstAdminName, sendWelcomeEmail } = parsed.data;

    this.logger.log({ event: 'create-customer.start', name, adminEmail: firstAdminEmail, actor: actorName });

    const customer = await this.createCustomer.execute({ name, actorName, actorRole });

    this.logger.log({ event: 'create-customer.tenant-created', customerId: customer.id, slug: customer.slug });

    if (!firstAdminEmail || !firstAdminName) {
      this.logger.log({ event: 'create-customer.no-admin', customerId: customer.id });
      return customer;
    }

    try {
      const admin = await this.provisionAdmin.execute({
        customerId: customer.id,
        tenantName: name,
        email: firstAdminEmail,
        name: firstAdminName,
        skipEmail: !sendWelcomeEmail,
      });
      this.logger.log({
        event: 'create-customer.admin-provisioned',
        customerId: customer.id,
        adminUserId: admin.userId,
        adminStatus: admin.status,
      });
      return { ...customer, adminUserId: admin.userId, adminStatus: admin.status };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.error({
        event: 'create-customer.admin-provision-failed',
        customerId: customer.id,
        adminEmail: firstAdminEmail,
        reason,
      });
      // Tenant criado com sucesso — provisionamento de admin falhou.
      // Retorna 201 com aviso para não bloquear a criação do cliente. O aviso é a
      // mensagem genérica: `reason` carrega detalhe de upstream e fica só no log acima.
      return { ...customer, adminWarning: SERVICE_UNSTABLE_MESSAGE };
    }
  }

  @Post(':id/plan')
  @Roles('mjv-admin')
  @HttpCode(200)
  async assignPlanToCustomer(@Param('id') id: string, @Req() req: Request) {
    const parsed = AssignPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.assignPlan.execute({ customerId: id, planId: parsed.data.planId });
  }

  @Patch(':id')
  @Roles('mjv-admin')
  @HttpCode(200)
  async update(@Param('id') id: string, @Req() req: Request) {
    const parsed = UpdateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    return this.updateCustomer.execute({ customerId: id, actorName, actorRole, ...parsed.data });
  }

  @Patch(':id/tools')
  @Roles('mjv-admin')
  @HttpCode(200)
  async updateTools(@Param('id') id: string, @Req() req: Request) {
    const parsed = UpdateTenantToolsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    return this.updateTenantTools.execute({
      customerId: id,
      toolsEnabled: parsed.data.toolsEnabled,
      actorName,
      actorRole,
    });
  }

  // Tetos de uso do cliente (accordion "Capacidade" do drill-in). Só grava:
  // as features ainda não aplicam os tetos.
  @Patch(':id/capacity')
  @Roles('mjv-admin')
  @HttpCode(200)
  async updateCapacity(@Param('id') id: string, @Req() req: Request) {
    const parsed = UpdateTenantCapacitySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    return this.updateTenantCapacity.execute({
      customerId: id,
      capacityLimits: parsed.data.capacityLimits,
      actorName,
      actorRole,
    });
  }

  @Patch(':id/disable')
  @Roles('mjv-admin')
  @HttpCode(200)
  async disable(@Param('id') id: string) {
    return this.disableCustomer.execute({ customerId: id });
  }

  // O par do disable: até 22/10/2026 não existia, e o "Reativar" do Settings só
  // mudava o estado da tela (o cliente voltava pausado no F5).
  @Patch(':id/enable')
  @Roles('mjv-admin')
  @HttpCode(200)
  async enable(@Param('id') id: string) {
    return this.enableCustomer.execute({ customerId: id });
  }

  // Exclusão lógica (`deleted_at`): o cliente some da lista e os usuários dele
  // perdem o acesso. O `x-tenant-id` vem do gateway, re-derivado do JWT.
  @Delete(':id')
  @Roles('mjv-admin')
  @HttpCode(204)
  async remove(@Param('id') id: string, @Headers('x-tenant-id') actorTenantId?: string) {
    await this.deleteCustomer.execute({ customerId: id, actorTenantId });
  }
}
