import { Module } from '@nestjs/common';
import { InternalsController } from './internals.controller';
import { GetInternalUsageUseCase } from '../../../application/internal-usage/get-internal-usage.usecase';
import { GetInternalAuditUseCase } from '../../../application/internal-audit/get-internal-audit.usecase';
import { PersistenceModule } from '../../../infrastructure/persistence/persistence.module';

@Module({
  imports: [PersistenceModule],
  controllers: [InternalsController],
  providers: [
    GetInternalUsageUseCase,
    GetInternalAuditUseCase,
  ],
})
export class InternalsModule {}
