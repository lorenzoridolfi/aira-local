import * as path from 'node:path';
import { config } from 'dotenv';

// Carrega .env.test ANTES de qualquer import do AppModule, pois src/config/env.ts
// lê process.env no load do módulo (DATABASE_URL, KEYCLOAK_URL etc.).
//
// É usado em dois contextos:
// - setupFile: roda no PROCESSO de teste (o globalSetup roda em processo separado
//   e suas env vars não propagam), garantindo as envs antes dos imports.
// - global-setup.ts: importa este módulo para reaproveitar o mesmo loader.
// `override: true` preserva a semântica do parser manual original: o .env.test
// SEMPRE vence o ambiente, para o e2e nunca rodar/migrar contra o DB de dev se
// alguém tiver DATABASE_URL exportado no shell.
const envTestPath = path.resolve(__dirname, '../../.env.test');
config({ path: envTestPath, override: true });

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://aira:aira@localhost:5432/aira_app_test';
}
