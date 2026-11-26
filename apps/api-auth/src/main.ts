import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { env } from './config/env';
import { loadSecretIntoEnv } from './config/secret-loader';
import { DomainExceptionFilter } from './presentation/filters/domain-exception.filter';

async function bootstrap() {
  await loadSecretIntoEnv();
  // Dynamic import ensures AppModule (and its @Module decorators that access env)
  // are evaluated only after secrets are loaded into process.env.
  // t
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  app.useLogger(app.get(Logger));
  // cookie-parser deve preceder os handlers/guards que leem req.cookies
  // (aira_rt no refresh/logout, aira_csrf no CsrfGuard). Sem segredo de
  // assinatura — os cookies de auth não são signed.
  app.use(cookieParser());
  app.useGlobalFilters(new DomainExceptionFilter());

  await app.listen(env.PORT, env.HOST);
}

void bootstrap();
