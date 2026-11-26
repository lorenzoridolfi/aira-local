import { Controller, Get, Post, Patch, Delete, HttpCode, Req, UseGuards, Param, Query } from '@nestjs/common';
import type { Request } from 'express';
import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { ValidationError } from '../../../domain/errors';
import {
  ListMjvMembersByCustomerUseCase,
  AddMjvMemberToCustomerUseCase,
  ListMjvMembersUseCase,
  UpdateMjvMemberRoleUseCase,
  DisableInternalMemberUseCase,
  EnableInternalMemberUseCase,
  UpdateMjvMemberFeatureFlagsUseCase,
  RemoveMjvMemberFromCustomerUseCase,
} from '../../../application/mjv-assignment';
import { AddMjvMemberSchema } from './dto/add-mjv-member.dto';
import { ListInternalMembersSchema } from './dto/list-internal-members.dto';
import { UpdateInternalMemberRoleSchema } from './dto/update-internal-member-role.dto';
import { UpdateFeatureFlagsSchema } from './dto/update-feature-flags.dto';

@Controller('admin')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class MjvAssignmentsController {
  constructor(
    private readonly listByCustomer: ListMjvMembersByCustomerUseCase,
    private readonly addToCustomer: AddMjvMemberToCustomerUseCase,
    private readonly listAll: ListMjvMembersUseCase,
    private readonly updateRole: UpdateMjvMemberRoleUseCase,
    private readonly disableMember: DisableInternalMemberUseCase,
    private readonly enableMember: EnableInternalMemberUseCase,
    private readonly updateFeatureFlags: UpdateMjvMemberFeatureFlagsUseCase,
    private readonly removeFromCustomer: RemoveMjvMemberFromCustomerUseCase,
  ) {}

  @Get('customers/:customerId/mjv-members')
  @HttpCode(200)
  async listMjvByCustomer(@Param('customerId') customerId: string) {
    return this.listByCustomer.execute({ customerId });
  }

  @Post('customers/:customerId/mjv-members')
  @HttpCode(201)
  async addMjvMember(@Param('customerId') customerId: string, @Req() req: Request) {
    const parsed = AddMjvMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.addToCustomer.execute({ customerId, mjvUserId: parsed.data.mjvUserId });
  }

  // Desfaz só a atribuição a este cliente; o usuário MJV segue nos demais.
  @Delete('customers/:customerId/mjv-members/:mjvUserId')
  @HttpCode(204)
  async removeMjvMember(
    @Param('customerId') customerId: string,
    @Param('mjvUserId') mjvUserId: string,
    @Req() req: Request,
  ): Promise<void> {
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    await this.removeFromCustomer.execute({ customerId, mjvUserId, actorName, actorRole });
  }

  @Get('members/internals')
  @HttpCode(200)
  async listInternalMembers(@Query() query: unknown) {
    const parsed = ListInternalMembersSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.listAll.execute(parsed.data);
  }

  @Patch('members/internals/:memberId/role')
  @HttpCode(200)
  async updateInternalMemberRole(@Param('memberId') memberId: string, @Req() req: Request) {
    const parsed = UpdateInternalMemberRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    return this.updateRole.execute({ memberId, actorName, actorRole, ...parsed.data });
  }

  @Patch('members/internals/:memberId/disable')
  @HttpCode(200)
  async disableInternalMember(@Param('memberId') memberId: string, @Req() req: Request) {
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    return this.disableMember.execute({ memberId, actorName, actorRole });
  }

  @Patch('members/internals/:memberId/enable')
  @HttpCode(200)
  async enableInternalMember(@Param('memberId') memberId: string, @Req() req: Request) {
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    const actorName = user?.name;
    const actorRole = user?.roles?.find((r) => r.startsWith('mjv-'));
    return this.enableMember.execute({ memberId, actorName, actorRole });
  }

  @Patch('customers/:customerId/mjv-members/:mjvUserId/feature-flags')
  @HttpCode(200)
  async updateMjvMemberFeatureFlags(
    @Param('customerId') customerId: string,
    @Param('mjvUserId') mjvUserId: string,
    @Req() req: Request,
  ) {
    const parsed = UpdateFeatureFlagsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.updateFeatureFlags.execute({ customerId, mjvUserId, flags: parsed.data.flags });
  }
}
