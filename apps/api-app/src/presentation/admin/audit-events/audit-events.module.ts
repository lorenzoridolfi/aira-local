import { Module } from '@nestjs/common';
import { AuditEventsController } from './audit-events.controller';
import { ListAuditEventsUseCase } from '../../../application/audit-event/list-audit-events.usecase';
import { AUDIT_EVENT_REPOSITORY } from '../../../domain/audit-event/audit-event.repository';
import { MockAuditEventRepository } from '../../../infrastructure/persistence/audit-event/mock-audit-event.repository';

@Module({
  controllers: [AuditEventsController],
  providers: [
    ListAuditEventsUseCase,
    // @mock — trocar useClass por PrismaAuditEventRepository quando o model existir.
    { provide: AUDIT_EVENT_REPOSITORY, useClass: MockAuditEventRepository },
  ],
})
export class AuditEventsModule {}
