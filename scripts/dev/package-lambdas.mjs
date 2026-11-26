#!/usr/bin/env node
/**
 * Empacota as Lambdas do projeto em ZIPs prontos para deploy no ministack.
 *
 * - Node.js lambdas (infra/lambdas/*): zip do diretório com node_modules.
 * - Python lambdas (infra/lambdas/rag-pipeline-0N-<name>/): zip com `pip install -t`
 *   das dependências + código + shared/ (somente embed-and-store).
 *
 * Os ZIPs são gerados em .lambdas-dist/ (gitignored).
 * Cross-platform (Windows + macOS) e idempotente.
 */

import { execSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  cpSync,
  createWriteStream,
} from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { ZipArchive } = require('archiver');

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const ROOT = resolve(__dirname, '..', '..');
const DIST_DIR = join(ROOT, '.lambdas-dist');

const log = (...args) => console.log('[package-lambdas]', ...args);

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

function copyDir(src, dest) {
  cpSync(src, dest, { recursive: true });
}

function zipDirectory(sourceDir, outputPath) {
  rmSync(outputPath, { force: true });
  return new Promise((resolveP, reject) => {
    const output = createWriteStream(outputPath);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    output.on('close', resolveP);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(sourceDir, false);
    archive.finalize();
  });
}

async function packageNodeLambda(name, lambdaDir) {
  log(`empacotando Node.js lambda: ${name}`);
  const stagingDir = join(DIST_DIR, `_staging_${name}`);
  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });

  copyDir(lambdaDir, stagingDir);

  const pkgJsonPath = join(stagingDir, 'package.json');
  if (existsSync(pkgJsonPath)) {
    execSync('npm install --omit=dev --silent', { cwd: stagingDir, stdio: 'pipe' });
  }

  const outputPath = join(DIST_DIR, `${name}.zip`);
  await zipDirectory(stagingDir, outputPath);
  rmSync(stagingDir, { recursive: true, force: true });
  log(`  → ${relative(ROOT, outputPath)}`);
  return outputPath;
}

const LAMBDA_PLATFORM = process.env.LAMBDA_PLATFORM ?? 'manylinux2014_x86_64';

function resolvePipCommand() {
  try {
    execSync('pip3 --version', { stdio: 'pipe' });
    return 'pip3';
  } catch {
    return 'pip';
  }
}

async function packagePythonLambda(name, lambdaDir, extras = [], opts = {}) {
  log(`empacotando Python lambda: ${name}`);
  const stagingDir = join(DIST_DIR, `_staging_${name}`);
  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });

  const requirementsPath = join(lambdaDir, 'requirements.txt');
  if (existsSync(requirementsPath)) {
    const pip = resolvePipCommand();
    const platform = opts.platform ?? LAMBDA_PLATFORM;
    execSync(
      `${pip} install -q --target "${stagingDir}" -r "${requirementsPath}" --platform ${platform} --only-binary=:all: --python-version 3.12 --implementation cp`,
      { stdio: 'pipe' }
    );
  }

  const handlerFiles = readdirSync(lambdaDir).filter(
    (f) => f.endsWith('.py') || f === 'requirements.txt'
  );
  for (const file of handlerFiles) {
    cpSync(join(lambdaDir, file), join(stagingDir, file));
  }

  for (const extraDir of extras) {
    const destDir = join(stagingDir, extraDir.name);
    copyDir(extraDir.path, destDir);
  }

  const outputPath = join(DIST_DIR, `${name}.zip`);
  await zipDirectory(stagingDir, outputPath);
  rmSync(stagingDir, { recursive: true, force: true });
  log(`  → ${relative(ROOT, outputPath)}`);
  return outputPath;
}

export async function packageAllLambdas() {
  ensureDir(DIST_DIR);

  const results = {};

  results['ai-document'] = await packageNodeLambda(
    'ai-document',
    join(ROOT, 'infra', 'lambdas', 'ai-document')
  );

  results['rag-status-callback'] = await packageNodeLambda(
    'rag-status-callback',
    join(ROOT, 'infra', 'lambdas', 'rag-status-callback')
  );

  const ragLambdasRoot = join(ROOT, 'infra', 'lambdas');
  const ragSharedDir = join(ragLambdasRoot, 'shared');

  results['rag-extract-text'] = await packagePythonLambda(
    'rag-extract-text',
    join(ragLambdasRoot, 'rag-pipeline-01-extract-text')
  );

  results['rag-chunk-text'] = await packagePythonLambda(
    'rag-chunk-text',
    join(ragLambdasRoot, 'rag-pipeline-02-chunk-text')
  );

  results['rag-embed-and-store'] = await packagePythonLambda(
    'rag-embed-and-store',
    join(ragLambdasRoot, 'rag-pipeline-03-embed-and-store'),
    [{ name: 'shared', path: ragSharedDir }]
  );

  log('empacotamento concluído');
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  packageAllLambdas().catch((err) => {
    console.error('[package-lambdas] erro:', err.message ?? err);
    process.exit(1);
  });
}
