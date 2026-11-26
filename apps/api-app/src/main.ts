import 'dotenv/config';

import 'reflect-metadata';
import { json, urlencoded } from 'express';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Logger } from 'nestjs-pino';
import { loadSecretIntoEnv } from './config/secret-loader';
import { DomainExceptionFilter } from './presentation/filters/domain-exception.filter';

const RAW_STREAM_PATHS = ['/internal/documents/upload'];

async function bootstrap() {
  await loadSecretIntoEnv();
  // Import dinâmico: AppModule (e seus @Module que acessam env) e o env (Proxy Zod)
  // só são avaliados APÓS os secrets entrarem em process.env. Sem isso, vars que vêm
  // só do Secrets Manager (ex.: INTERNAL_UPLOAD_TOKEN) ficam no default. Espelha o
  // api-auth (D-AJR-01 / bug do token interno divergente no login local).
  // f
  const { AppModule } = await import('./app.module');
  const { env } = await import('./config/env');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  app.useLogger(app.get(Logger));
  app.useGlobalFilters(new DomainExceptionFilter());

  const PARTS_PATH_REGEX = /^\/uploads\/[^/]+\/parts\/\d+/;
  const skipBodyParser = (req: { url: string }): boolean =>
    RAW_STREAM_PATHS.some((p) => req.url === p || req.url.startsWith(`${p}?`)) ||
    PARTS_PATH_REGEX.test(req.url);

  const jsonParser = json({ limit: '1mb' });
  const urlencodedParser = urlencoded({ extended: true, limit: '1mb' });
  app.use((req: { url: string }, res: unknown, next: () => void) => {
    if (skipBodyParser(req)) return next();
    jsonParser(req as never, res as never, next);
  });
  app.use((req: { url: string }, res: unknown, next: () => void) => {
    if (skipBodyParser(req)) return next();
    urlencodedParser(req as never, res as never, next);
  });

  app.useWebSocketAdapter(new IoAdapter(app));

  await app.listen(env.PORT, env.HOST);
}

void bootstrap();
