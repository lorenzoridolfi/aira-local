import { Module } from '@nestjs/common';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { LeadsController } from './leads.controller';
import { CreateLeadUseCase } from '../../application/lead/create-lead.usecase';

@Module({
  imports: [PersistenceModule],
  controllers: [LeadsController],
  providers: [CreateLeadUseCase],
})
export class LeadsModule {}
