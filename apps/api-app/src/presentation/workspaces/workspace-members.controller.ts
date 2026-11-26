import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { WorkspaceValidationError } from '../../domain/errors/workspace-errors';
import {
  AddMemberUseCase,
  ListMembersUseCase,
  UpdateMemberRoleUseCase,
  RemoveMemberUseCase,
} from '../../application/workspace-member';
import { AddMemberSchema } from './dto/add-member.dto';
import { UpdateMemberRoleSchema } from './dto/update-member-role.dto';

@Controller('workspaces/:workspaceId/members')
@UseGuards(RolesGuard)
@Roles('mjv-admin', 'mjv-member')
export class WorkspaceMembersController {
  constructor(
    private readonly addMember: AddMemberUseCase,
    private readonly listMembers: ListMembersUseCase,
    private readonly updateMemberRole: UpdateMemberRoleUseCase,
    private readonly removeMember: RemoveMemberUseCase
  ) {}

  @Post()
  @HttpCode(201)
  async add(
    @Param('workspaceId') workspaceId: string,
    @Req() req: Request,
    @Headers('x-tenant-id') tenantId: string
  ) {
    const parsed = AddMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new WorkspaceValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    return this.addMember.execute({
      tenantId,
      workspaceId,
      userId: parsed.data.userId,
      role: parsed.data.role,
    });
  }

  @Get()
  @HttpCode(200)
  async list(
    @Param('workspaceId') workspaceId: string,
    @Headers('x-tenant-id') tenantId: string
  ) {
    return this.listMembers.execute({ tenantId, workspaceId });
  }

  @Patch(':userId')
  @HttpCode(200)
  async updateRole(
    @Param('workspaceId') workspaceId: string,
    @Param('userId') userId: string,
    @Req() req: Request,
    @Headers('x-tenant-id') tenantId: string
  ) {
    const parsed = UpdateMemberRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new WorkspaceValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    return this.updateMemberRole.execute({
      tenantId,
      workspaceId,
      userId,
      role: parsed.data.role,
    });
  }

  @Delete(':userId')
  @HttpCode(204)
  async remove(
    @Param('workspaceId') workspaceId: string,
    @Param('userId') userId: string,
    @Headers('x-tenant-id') tenantId: string
  ) {
    await this.removeMember.execute({ tenantId, workspaceId, userId });
  }
}
