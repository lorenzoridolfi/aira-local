import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { CustomerScopeGuard } from '../../common/guards/customer-scope.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { WorkspaceValidationError } from '../../domain/errors/workspace-errors';
import {
  CreateWorkspaceUseCase,
  GetWorkspaceUseCase,
  ListWorkspacesUseCase,
  UpdateWorkspaceUseCase,
  DeleteWorkspaceUseCase,
} from '../../application/workspace';
import { CreateWorkspaceSchema } from './dto/create-workspace.dto';
import { UpdateWorkspaceSchema } from './dto/update-workspace.dto';
import { ListWorkspacesSchema } from './dto/list-workspaces.dto';

@Controller('workspaces')
// Raio explícito (TD-1): o `CustomerScopeGuard` vale para TODOS os handlers deste
// controller e só deles. `RolesGuard` vem antes de propósito — quem não pode
// entrar é barrado sem que o escopo chegue a ser resolvido.
@UseGuards(RolesGuard, CustomerScopeGuard)
@Roles('mjv-admin', 'mjv-member', 'customer-admin', 'customer-member')
export class WorkspacesController {
  constructor(
    private readonly createWorkspace: CreateWorkspaceUseCase,
    private readonly getWorkspace: GetWorkspaceUseCase,
    private readonly listWorkspaces: ListWorkspacesUseCase,
    private readonly updateWorkspace: UpdateWorkspaceUseCase,
    private readonly deleteWorkspace: DeleteWorkspaceUseCase
  ) {}

  @Post()
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @TenantId() tenantId: string
  ) {
    const parsed = CreateWorkspaceSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new WorkspaceValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    return this.createWorkspace.execute({
      tenantId,
      name: parsed.data.name,
      icon: parsed.data.icon,
      color: parsed.data.color,
      context: parsed.data.context,
    });
  }

  @Get()
  @HttpCode(200)
  async list(
    @TenantId() tenantId: string,
    @Query() query: Record<string, string>
  ) {
    const parsed = ListWorkspacesSchema.safeParse(query);
    if (!parsed.success) {
      throw new WorkspaceValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }

    return this.listWorkspaces.execute({
      tenantId,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  }

  @Get(':id')
  @HttpCode(200)
  async get(
    @Param('id') id: string,
    @TenantId() tenantId: string
  ) {
    return this.getWorkspace.execute({ tenantId, workspaceId: id });
  }

  @Put(':id')
  @HttpCode(200)
  async update(
    @Param('id') id: string,
    @Req() req: Request,
    @TenantId() tenantId: string
  ) {
    const parsed = UpdateWorkspaceSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new WorkspaceValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    return this.updateWorkspace.execute({
      tenantId,
      workspaceId: id,
      name: parsed.data.name,
      icon: parsed.data.icon,
      color: parsed.data.color,
      context: parsed.data.context,
    });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @TenantId() tenantId: string
  ) {
    await this.deleteWorkspace.execute({ tenantId, workspaceId: id });
  }
}
