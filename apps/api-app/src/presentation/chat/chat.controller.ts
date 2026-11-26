import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { CustomerScopeGuard } from '../../common/guards/customer-scope.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { ChatService } from '../../application/chat/chat.service';

const CreateSessionSchema = z.object({
  name: z.string().max(255).optional(),
});

const RenameSessionSchema = z.object({
  name: z.string().min(1).max(255),
});

const MessagesQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

@Controller('workspaces/:wsId/chat')
// Raio explícito (TD-1): o `CustomerScopeGuard` vale para TODOS os handlers deste
// controller e só deles. `RolesGuard` vem antes de propósito — quem não pode
// entrar é barrado sem que o escopo chegue a ser resolvido.
@UseGuards(RolesGuard, CustomerScopeGuard)
@Roles('mjv-admin', 'mjv-member', 'customer-admin', 'customer-member')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('sessions')
  async listSessions(
    @Param('wsId') wsId: string,
    @TenantId() tenantId: string,
    @Headers('x-user-sub') userId: string,
  ) {
    return this.chatService.listSessions(tenantId, wsId, userId);
  }

  @Post('sessions')
  @HttpCode(201)
  async createSession(
    @Param('wsId') wsId: string,
    @TenantId() tenantId: string,
    @Headers('x-user-sub') userId: string,
    @Req() req: Request,
  ) {
    const parsed = CreateSessionSchema.safeParse(req.body);
    const name = parsed.success ? parsed.data.name : undefined;
    return this.chatService.createSession(tenantId, wsId, userId, name);
  }

  @Patch('sessions/:id')
  async renameSession(
    @Param('id') id: string,
    @TenantId() tenantId: string,
    @Headers('x-user-sub') userId: string,
    @Req() req: Request,
  ) {
    const parsed = RenameSessionSchema.parse(req.body);
    return this.chatService.renameSession(tenantId, id, userId, parsed.name);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async deleteSession(
    @Param('id') id: string,
    @TenantId() tenantId: string,
    @Headers('x-user-sub') userId: string,
  ) {
    await this.chatService.deleteSession(tenantId, id, userId);
  }

  @Get('sessions/:id/messages')
  async listMessages(
    @Param('id') id: string,
    @TenantId() tenantId: string,
    @Headers('x-user-sub') userId: string,
    @Query() query: Record<string, string>,
  ) {
    const parsed = MessagesQuerySchema.parse(query);
    return this.chatService.listMessages(tenantId, id, userId, parsed.cursor, parsed.limit);
  }
}
