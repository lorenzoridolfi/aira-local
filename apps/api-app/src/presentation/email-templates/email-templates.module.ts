import { Module } from '@nestjs/common';
import { EmailScenariosController, EmailMessagesController } from './email-templates.controller';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import {
  ListScenariosUseCase,
  CreateScenarioUseCase,
  UpdateScenarioUseCase,
  DeleteScenarioUseCase,
  GetMessageUseCase,
  UpsertMessageUseCase,
  ResetMessageUseCase,
} from '../../application/email-template';

@Module({
  imports: [PersistenceModule],
  controllers: [EmailScenariosController, EmailMessagesController],
  providers: [
    ListScenariosUseCase,
    CreateScenarioUseCase,
    UpdateScenarioUseCase,
    DeleteScenarioUseCase,
    GetMessageUseCase,
    UpsertMessageUseCase,
    ResetMessageUseCase,
  ],
})
export class EmailTemplatesModule {}
