import { ensureVenv, python, runInVenv } from './venv-utils.mjs';

ensureVenv();
// Sem banco por padrão: pula os testes marcados `pg` (exigem PERSONAS_QUALI_TEST_DB).
runInVenv(python, ['-m', 'pytest', '-q', '-m', 'not pg']);
