import { Module } from '@nestjs/common';
import { APP_PROVISION_PORT } from '../../config/constants';
import { AppUserClient } from './app-provision.client';

@Module({
  providers: [{ provide: APP_PROVISION_PORT, useClass: AppUserClient }],
  exports: [APP_PROVISION_PORT],
})
export class AppInfraModule {}
