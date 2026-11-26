import { Module } from '@nestjs/common';
import { PersistenceModule } from '../../../infrastructure/persistence/persistence.module';
import { PlansController } from './plans.controller';
import { CreatePlanUseCase } from '../../../application/plan/create-plan.usecase';
import { ListPlansUseCase } from '../../../application/plan/list-plans.usecase';
import { UpdatePlanUseCase } from '../../../application/plan/update-plan.usecase';

@Module({
  imports: [PersistenceModule],
  controllers: [PlansController],
  providers: [
    CreatePlanUseCase,
    ListPlansUseCase,
    UpdatePlanUseCase,
  ],
  exports: [ListPlansUseCase],
})
export class PlansModule {}
