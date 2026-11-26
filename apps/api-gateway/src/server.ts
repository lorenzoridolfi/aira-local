import pino from 'pino';
import { loadSecretIntoEnv } from './config/secret-loader.js';
import { buildApp } from './app.js';
import { env } from './config/env.js';
import { UPSTREAM_URL_KEYS, upstreamUrlOrigin } from './config/upstream-origin.js';

const log = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { service: 'api-gateway' },
  formatters: { level: (label) => ({ level: label }) },
  timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
});

async function start() {
  const injectedKeys = await loadSecretIntoEnv();

  log.info(
    {
      context: 'StartupConfig',
      upstreams: Object.fromEntries(
        UPSTREAM_URL_KEYS.map((key) => [key, { value: env[key], origin: upstreamUrlOrigin(key, injectedKeys) }]),
      ),
    },
    'startup: URLs dos upstreams resolvidas',
  );

  const app = await buildApp();
  await app.listen({ port: env.PORT, host: env.HOST });
}

// Top-level await (o package.json declara `"type": "module"`) em vez de
// `start().catch(...)` — Sonar typescript:S7785.
//
// ⚠️ O `process.exit(1)` NÃO é opcional: falha de boot precisa matar o processo para o
// ECS entrar em crash-loop, que é o sinal de misconfig que a operação espera. Engolir o
// erro aqui transformaria "gateway não subiu" em container aparentemente saudável e sem
// gateway atrás dele.
try {
  await start();
} catch (err) {
  console.error(JSON.stringify({ level: 'fatal', service: 'api-gateway', err: String(err) }));
  process.exit(1);
}
