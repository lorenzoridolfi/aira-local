#!/usr/bin/env node
/**
 * Remove diretórios de forma cross-platform (substitui `rm -rf` em scripts npm).
 * Uso: node scripts/clean.mjs dir1 dir2 ...
 */
import { rmSync } from 'node:fs';

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error('clean.mjs: nenhum diretório informado');
  process.exit(1);
}
for (const target of targets) {
  rmSync(target, { recursive: true, force: true });
}
