import { Module } from '@nestjs/common';
import { SystemErrorsController } from './system-errors.controller';
import { ListSystemErrorsUseCase } from '../../../application/system-error/list-system-errors.usecase';
import { SYSTEM_ERROR_REPOSITORY } from '../../../domain/system-error/system-error.repository';
import { MockSystemErrorRepository } from '../../../infrastructure/persistence/system-error/mock-system-error.repository';

@Module({
  controllers: [SystemErrorsController],
  providers: [
    ListSystemErrorsUseCase,
    // @mock — trocar useClass por PrismaSystemErrorRepository quando o model existir.
    { provide: SYSTEM_ERROR_REPOSITORY, useClass: MockSystemErrorRepository },
  ],
})
export class SystemErrorsModule {}
