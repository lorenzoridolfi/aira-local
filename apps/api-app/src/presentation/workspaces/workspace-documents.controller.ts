import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { CustomerScopeGuard } from '../../common/guards/customer-scope.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { DocumentValidationError } from '../../domain/errors';
import {
  ListDocumentsUseCase,
  GetDocumentUseCase,
  RenameDocumentUseCase,
  DeleteDocumentUseCase,
  RetryIndexingUseCase,
} from '../../application/document';
import { ListDocumentsSchema } from './dto/list-documents.dto';
import { RenameDocumentSchema } from './dto/rename-document.dto';

@Controller('workspaces/:workspaceId/documents')
// Raio explícito (TD-1): o `CustomerScopeGuard` vale para TODOS os handlers deste
// controller e só deles. `RolesGuard` vem antes de propósito — quem não pode
// entrar é barrado sem que o escopo chegue a ser resolvido.
@UseGuards(RolesGuard, CustomerScopeGuard)
@Roles('mjv-admin', 'mjv-member', 'customer-admin', 'customer-member')
export class WorkspaceDocumentsController {
  constructor(
    private readonly listDocuments: ListDocumentsUseCase,
    private readonly getDocument: GetDocumentUseCase,
    private readonly renameDocument: RenameDocumentUseCase,
    private readonly deleteDocument: DeleteDocumentUseCase,
    private readonly retryIndexing: RetryIndexingUseCase,
  ) {}

  @Get()
  @HttpCode(200)
  async list(
    @Param('workspaceId') workspaceId: string,
    @TenantId() tenantId: string,
    @Query() query: Record<string, string>,
  ) {
    const parsed = ListDocumentsSchema.safeParse(query);
    if (!parsed.success) {
      throw new DocumentValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }

    return this.listDocuments.execute({
      tenantId,
      workspaceId,
      page: parsed.data.page,
      limit: parsed.data.limit,
    });
  }

  @Get(':id')
  @HttpCode(200)
  async get(
    @Param('id') id: string,
    @TenantId() tenantId: string,
  ) {
    return this.getDocument.execute({ tenantId, documentId: id });
  }

  @Patch(':id')
  @HttpCode(200)
  async rename(
    @Param('id') id: string,
    @Req() req: Request,
    @TenantId() tenantId: string,
  ) {
    const parsed = RenameDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new DocumentValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    await this.renameDocument.execute({
      tenantId,
      documentId: id,
      title: parsed.data.title,
    });

    return { id, title: parsed.data.title };
  }

  @Post(':id/retry')
  @HttpCode(202)
  async retry(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @TenantId() tenantId: string,
  ) {
    this.requireTenantId(tenantId);
    await this.retryIndexing.execute({ tenantId, workspaceId, documentId: id });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @TenantId() tenantId: string,
  ) {
    await this.deleteDocument.execute({ tenantId, documentId: id });
  }

  private requireTenantId(tenantId: string): void {
    if (!tenantId || tenantId.length === 0) {
      throw new DocumentValidationError('header x-tenant-id ausente');
    }
  }
}
