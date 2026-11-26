import { Module } from '@nestjs/common';
import { LoginGoogleUseCase } from '../../application/auth/login-google.usecase';
import { LoginLocalUseCase } from '../../application/auth/login-local.usecase';
import { LogoutUseCase } from '../../application/auth/logout.usecase';
import { RefreshTokenUseCase } from '../../application/auth/refresh-token.usecase';
import { CaptchaModule } from '../../infrastructure/captcha/captcha.module';
import { AppInfraModule } from '../../infrastructure/app/app.module';
import { GoogleModule } from '../../infrastructure/google/google.module';
import { RedisModule } from '../../infrastructure/redis/redis.module';
import { JwtTokenService } from '../../infrastructure/token/jwt-token.service';
import { AuthController } from './auth.controller';
import { CaptchaGuard } from './guards/captcha.guard';
import { CsrfGuard } from './guards/csrf.guard';

/**
 * Wiring do Authorization Server (auth-jwt-rs256, T14). Importa os módulos de
 * infra que exportam os ports (GOOGLE_AUTH_PORT, APP_PROVISION_PORT,
 * REFRESH_TOKEN_STORE_PORT, CAPTCHA_PORT) e provê os use-cases, o
 * JwtTokenService e os guards consumidos pelo AuthController.
 */
@Module({
  imports: [GoogleModule, AppInfraModule, RedisModule, CaptchaModule],
  controllers: [AuthController],
  providers: [
    LoginLocalUseCase,
    LoginGoogleUseCase,
    RefreshTokenUseCase,
    LogoutUseCase,
    // JwtTokenService recebe um JwtTokenConfig opcional (default lido do env via
    // construtor). Como o param tipado por interface não é resolvível pelo DI do
    // Nest, instanciamos via factory usando o default de env.
    { provide: JwtTokenService, useFactory: () => new JwtTokenService() },
    CsrfGuard,
    CaptchaGuard,
  ],
})
export class AuthModule {}
