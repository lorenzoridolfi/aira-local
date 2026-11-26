import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { stdSerializers } from 'pino';
import { AppController } from './app.controller';
import { maskInvitationToken } from './common/logging/mask-invitation-token';
import { GatewayContextGuard } from './common/guards/gateway-context.guard';
import { env } from './config/env';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { VectorsModule } from './infrastructure/vectors/vectors.module';
import { DocumentsModule } from './presentation/documents/documents.module';

import { UsersModule } from './presentation/users/users.module';
import { UploadsModule } from './presentation/uploads/uploads.module';
import { EmailTemplatesModule } from './presentation/email-templates/email-templates.module';
import { WorkspacesModule } from './presentation/workspaces/workspaces.module';
import { IndexingModule } from './infrastructure/queue/indexing.module';
import { PlansModule } from './presentation/admin/plans/plans.module';
import { CustomersModule } from './presentation/admin/customers/customers.module';
import { CustomerMembersModule } from './presentation/admin/customer-members/customer-members.module';
import { OrganizationModule } from './presentation/admin/organization/organization.module';
import { MjvAssignmentsModule } from './presentation/admin/mjv-assignments/mjv-assignments.module';
import { AuditEventsModule } from './presentation/admin/audit-events/audit-events.module';
import { SystemErrorsModule } from './presentation/admin/system-errors/system-errors.module';
import { OverdueInvoicesModule } from './presentation/admin/overdue-invoices/overdue-invoices.module';
import { DashboardModule } from './presentation/admin/dashboard/dashboard.module';
import { InternalsModule } from './presentation/admin/internals/internals.module';
import { InternalMigrateModule } from './presentation/internal/internal.module';
import { ChatModule } from './presentation/chat/chat.module';
import { LlmUsageModule } from './presentation/internal/llm-usage.module';
import { LeadsModule } from './presentation/leads/leads.module';
import { InvitationsModule } from './presentation/invitations/invitations.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.LOG_LEVEL,
        formatters: {
          level: (label) => ({ level: label }),
        },
        timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
        base: { service: 'api-app' },
        customProps: (req) => ({
          correlation_id: req.headers['x-correlation-id'] ?? null,
        }),
        // ⚠️ O token de aceite viaja no path (`/invitations/:token`) e o
        // serializer padrão do pino grava `req.url` inteiro. Sem esta máscara,
        // cada abertura do link de convite deixaria em log um segredo que vale
        // 7 dias e cria um usuário com senha — quem lê log teria os convites em
        // aberto. Só os dois paths do fluxo público são afetados; as rotas
        // administrativas de convite não têm token no path e seguem legíveis.
        serializers: {
          req(req: { url?: string }) {
            const serializado = stdSerializers.req(req as never);
            return { ...serializado, url: maskInvitationToken(serializado.url ?? '') };
          },
        },
      },
    }),
    // Rate limit da superfície pública de convite. `ttl` em ms na v6 — o env é
    // em segundos, como `AUTH_RATE_LIMIT_TTL`, e a conversão fica aqui (espelha
    // `api-auth/src/app.module.ts:29-31`).
    //
    // **Sem `ThrottlerGuard` global**: health, WebSocket e as rotas autenticadas
    // seguem sem limite. Só o `InvitationsController` declara o guard.
    //
    // ⚠️ MEDIDO (11/09/2026) — o que este limite é, de fato:
    //
    // 1. O tracker padrão é `req.ip`. O `api-app` só recebe tráfego pelo proxy
    //    do gateway e o Express está **sem** `trust proxy`, então `req.ip` é
    //    sempre o IP do gateway. Na prática, portanto, isto é um limite
    //    **global por rota**, não por cliente: bloqueia força bruta de token de
    //    forma absoluta, mas também permite que um único atacante consuma a
    //    janela e atrase o aceite de quem foi convidado de verdade. O limite
    //    por cliente de verdade pertence ao gateway (`config.rateLimit` no
    //    proxy `/app`, hoje ausente) e exige `trustProxy` + um XFF confiável —
    //    que a plataforma inteira ainda não tem. Está em Todos no STATE.md.
    //
    // 2. `getTracker` EXISTE na v6.5.0 (`ThrottlerOptions.getTracker`), então
    //    chavear por token era possível — e foi **rejeitado por medida, não por
    //    falta de suporte**: cada tentativa de força bruta carrega um token
    //    diferente, logo cada uma cairia num balde próprio que nunca enche
    //    (proteção zero), e ainda daria ao atacante o poder de alocar um
    //    registro em memória por palpite. O limite por IP é o que protege aqui.
    ThrottlerModule.forRoot([
      { ttl: env.INVITE_RATE_LIMIT_TTL * 1000, limit: env.INVITE_RATE_LIMIT_MAX },
    ]),
    PrismaModule,
    IndexingModule.register(),
    VectorsModule,
    DocumentsModule,
    UsersModule,
    UploadsModule,
    EmailTemplatesModule,
    WorkspacesModule,
    PlansModule,
    CustomersModule,
    CustomerMembersModule,
    OrganizationModule,
    MjvAssignmentsModule,
    AuditEventsModule,
    SystemErrorsModule,
    OverdueInvoicesModule,
    DashboardModule,
    InternalsModule,
    InternalMigrateModule,
    ChatModule,
    LlmUsageModule,
    LeadsModule,
    InvitationsModule,
  ],
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: GatewayContextGuard }],
})
export class AppModule {}
