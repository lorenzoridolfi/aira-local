import { Module } from '@nestjs/common';
import { CAPTCHA_PORT } from '../../config/constants';
import { RecaptchaClient } from './recaptcha.client';

/**
 * Módulo de infraestrutura de captcha.
 *
 * Exporta o CAPTCHA_PORT (ICaptchaPort) implementado pelo RecaptchaClient
 * para ser consumido pelo CaptchaGuard via injeção de dependência.
 */
@Module({
  providers: [
    {
      provide: CAPTCHA_PORT,
      useClass: RecaptchaClient,
    },
  ],
  exports: [CAPTCHA_PORT],
})
export class CaptchaModule {}
