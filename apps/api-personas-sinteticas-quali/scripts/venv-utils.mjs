import { existsSync } from 'fs';
import { join } from 'path';
import { execSync, spawn } from 'child_process';
import { platform } from 'os';

const isWindows = platform() === 'win32';
const root = join(import.meta.dirname, '..');

// Layout novo (hexagonal): pyproject.toml + src/personas_sinteticas_quali, venv em .venv.
export const venvDir = join(root, '.venv');
export const binDir = isWindows ? join(venvDir, 'Scripts') : join(venvDir, 'bin');
export const python = join(binDir, isWindows ? 'python.exe' : 'python');
export const pip = join(binDir, isWindows ? 'pip.exe' : 'pip');
export const uvicorn = join(binDir, isWindows ? 'uvicorn.exe' : 'uvicorn');
export const alembic = join(binDir, isWindows ? 'alembic.exe' : 'alembic');

export function findSystemPython() {
  const candidates = isWindows
    ? ['python3.13', 'python3', 'python']
    : ['python3.13', 'python3'];
  for (const cmd of candidates) {
    try {
      const out = execSync(`${cmd} --version`, { stdio: 'pipe' }).toString();
      if (out.includes('Python')) return cmd;
    } catch {}
  }
  throw new Error('Python not found. Install Python 3.13 and ensure it is on PATH.');
}

export function ensureVenv() {
  if (existsSync(python)) return;
  const sysPython = findSystemPython();
  console.log(`Creating venv with ${sysPython}...`);
  execSync(`${sysPython} -m venv .venv`, { cwd: root, stdio: 'inherit' });
  console.log('Installing project (editable, com deps de dev)...');
  execSync(`"${pip}" install -q --upgrade pip`, { cwd: root, stdio: 'inherit', shell: true });
  execSync(`"${pip}" install -q -e ".[dev]"`, { cwd: root, stdio: 'inherit', shell: true });
}

export function runInVenv(bin, args, opts = {}) {
  const proc = spawn(bin, args, { cwd: root, stdio: 'inherit', ...opts });
  proc.on('exit', (code) => process.exit(code ?? 1));
  return proc;
}
