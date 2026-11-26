import { ensureVenv, uvicorn, runInVenv } from './venv-utils.mjs';

ensureVenv();
// Src layout: `--app-dir src` põe `src/` no sys.path; cwd fica na raiz (assets).
runInVenv(uvicorn, [
  'main:app',
  '--app-dir',
  'src',
  '--host',
  '0.0.0.0',
  '--port',
  '5803',
]);
