import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { CustomerScopeGuard } from '../../common/guards/customer-scope.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { UploadValidationError } from '../../domain/errors';
import {
  InitiateUploadUseCase,
  UploadPartUseCase,
  CompleteUploadUseCase,
  AbortUploadUseCase,
  GetUploadStatusUseCase,
} from '../../application/upload';
import { InitiateUploadSchema } from './dto/initiate-upload.dto';
import { CompleteUploadSchema } from './dto/complete-upload.dto';

@Controller('uploads')
// O `CustomerScopeGuard` faz o upload cair no cliente selecionado pelo mjv-admin,
// o mesmo tenant que a listagem de documentos e o RAG do chat usam. Sem ele o
// documento ficava no tenant do token e sumia do espaço.
@UseGuards(RolesGuard, CustomerScopeGuard)
@Roles('mjv-admin', 'mjv-member', 'customer-admin', 'customer-member')
export class UploadsController {
  constructor(
    private readonly initiateUpload: InitiateUploadUseCase,
    private readonly uploadPart: UploadPartUseCase,
    private readonly completeUpload: CompleteUploadUseCase,
    private readonly abortUpload: AbortUploadUseCase,
    private readonly getUploadStatus: GetUploadStatusUseCase
  ) {}

  @Post()
  @HttpCode(201)
  async initiate(
    @Req() req: Request,
    @TenantId() tenantId: string
  ) {
    this.requireTenantId(tenantId);
    const parsed = InitiateUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new UploadValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    return this.initiateUpload.execute({
      tenantId,
      workspaceId: parsed.data.workspaceId,
      fileName: parsed.data.fileName,
      mimeType: parsed.data.mimeType,
      fileSize: parsed.data.fileSize,
    });
  }

  @Put(':uploadId/parts/:partNumber')
  @HttpCode(200)
  async part(
    @Param('uploadId') uploadId: string,
    @Param('partNumber') partNumberRaw: string,
    @TenantId() tenantId: string,
    @Req() req: Request
  ) {
    this.requireTenantId(tenantId);
    const partNumber = Number(partNumberRaw);
    if (!Number.isInteger(partNumber) || partNumber < 1) {
      throw new UploadValidationError('partNumber inválido');
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    const body = Buffer.concat(chunks);

    return this.uploadPart.execute({ uploadId, tenantId, partNumber, body });
  }

  @Post(':uploadId/complete')
  @HttpCode(200)
  async complete(
    @Param('uploadId') uploadId: string,
    @TenantId() tenantId: string,
    @Req() req: Request
  ) {
    this.requireTenantId(tenantId);
    const parsed = CompleteUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new UploadValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    return this.completeUpload.execute({
      uploadId,
      tenantId,
      parts: parsed.data.parts,
    });
  }

  @Delete(':uploadId')
  @HttpCode(204)
  async abort(
    @Param('uploadId') uploadId: string,
    @TenantId() tenantId: string
  ) {
    this.requireTenantId(tenantId);
    await this.abortUpload.execute({ uploadId, tenantId });
  }

  @Get(':uploadId')
  @HttpCode(200)
  async status(
    @Param('uploadId') uploadId: string,
    @TenantId() tenantId: string
  ) {
    this.requireTenantId(tenantId);
    return this.getUploadStatus.execute({ uploadId, tenantId });
  }

  private requireTenantId(tenantId: string): void {
    if (!tenantId || tenantId.length === 0) {
      throw new UploadValidationError('header x-tenant-id ausente');
    }
  }
}
