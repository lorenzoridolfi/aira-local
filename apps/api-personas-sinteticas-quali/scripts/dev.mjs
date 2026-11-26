import { ensureVenv, uvicorn, runInVenv } from './venv-utils.mjs';

ensureVenv();
runInVenv(uvicorn, [
  'personas_sinteticas_quali.main:app',
  '--reload',
  '--host',
  '0.0.0.0',
  '--port',
  '8000',
]);
