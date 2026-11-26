#!/usr/bin/env node
/**
 * Configura core.hooksPath para .githooks de forma cross-platform.
 * Falha silenciosamente fora de um repo git (ex.: tarball em CI).
 */
import { execFileSync } from 'node:child_process';

try {
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], {
    stdio: 'ignore',
  });
} catch {
  // sem git ou fora de repo — segue o jogo
}
