import { ensureVenv, uvicorn, runInVenv } from './venv-utils.mjs';

ensureVenv();
// Src layout: o código vive em `src/` (cwd = pasta do app). `--app-dir src`
// adiciona `src/` ao sys.path para resolver `main:app`; o cwd continua na raiz,
// onde ficam os assets (crew_data/, data/, static/, .env).
runInVenv(uvicorn, [
  'main:app',
  '--app-dir',
  'src',
  '--reload',
  '--host',
  '0.0.0.0',
  '--port',
  '5803',
]);
