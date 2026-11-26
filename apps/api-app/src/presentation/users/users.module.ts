import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { UsersController } from './users.controller';
import { ProvisionUserUseCase } from '../../application/use-cases/provision-user.use-case';
import { VerifyCredentialsUseCase } from '../../application/use-cases/verify-credentials.use-case';
import { FindUserByEmailUseCase } from '../../application/use-cases/find-user-by-email.use-case';
import { UserRepository } from '../../infrastructure/prisma/user.repository';
import { PasswordService } from '../../infrastructure/users/password.service';
import { InternalAuthMiddleware } from '../middleware/internal-auth.middleware';
import { CorrelationIdMiddleware } from '../middleware/correlation-id.middleware';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { GetTenantToolsUseCase } from '../../application/customer/get-tenant-tools.usecase';

@Module({
  imports: [PersistenceModule],
  controllers: [UsersController],
  providers: [
    GetTenantToolsUseCase,
    ProvisionUserUseCase,
    VerifyCredentialsUseCase,
    FindUserByEmailUseCase,
    UserRepository,
    PasswordService,
  ],
})
export class UsersModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(CorrelationIdMiddleware, InternalAuthMiddleware)
      .forRoutes(
        { path: 'internal/users/provision', method: RequestMethod.POST },
        { path: 'internal/users/verify-credentials', method: RequestMethod.POST },
        { path: 'internal/users/by-email', method: RequestMethod.GET },
        { path: 'internal/users/:id/touch-access', method: RequestMethod.POST },
      );
  }
}
