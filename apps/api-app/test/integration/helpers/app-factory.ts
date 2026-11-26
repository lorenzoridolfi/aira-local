import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { json, urlencoded } from 'express';
import { AppModule } from '../../../src/app.module';
import { DomainExceptionFilter } from '../../../src/presentation/filters/domain-exception.filter';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();

  // Silencia logs nos testes para evitar ruído e possíveis erros do nestjs-pino
  app.useLogger(false);

  app.useGlobalFilters(new DomainExceptionFilter());
  app.use(json({ limit: '1mb' }));
  app.use(urlencoded({ extended: true, limit: '1mb' }));

  await app.init();
  return app;
}
