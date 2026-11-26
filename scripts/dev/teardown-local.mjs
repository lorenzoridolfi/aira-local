#!/usr/bin/env node
/**
 * Derruba a stack local e apaga volumes (dados do Postgres são perdidos).
 * Recursos AWS NÃO são afetados — eles vivem na AWS real (CDK ministack).
 *
 * Cross-platform: usa Node.js para invocar `docker compose`.
 */

import { spawnSync } from 'node:child_process';

const result = spawnSync('docker', ['compose', 'down', '-v'], {
  stdio: 'inherit',
  shell: false,
});
process.exit(result.status ?? 0);
