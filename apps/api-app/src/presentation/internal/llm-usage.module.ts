import { Module } from '@nestjs/common';
import { RecordLlmUsageUseCase } from '../../application/llm-usage/record-llm-usage.usecase';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { LlmUsageController } from './llm-usage.controller';

@Module({
  imports: [PersistenceModule],
  controllers: [LlmUsageController],
  providers: [RecordLlmUsageUseCase],
})
export class LlmUsageModule {}
