import { Module } from '@nestjs/common';
import { GOOGLE_AUTH_PORT } from '../../config/constants';
import { GoogleAuthClient } from './google-auth.client';

@Module({
  providers: [{ provide: GOOGLE_AUTH_PORT, useClass: GoogleAuthClient }],
  exports: [GOOGLE_AUTH_PORT],
})
export class GoogleModule {}
