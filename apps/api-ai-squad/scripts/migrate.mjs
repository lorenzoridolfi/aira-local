// `alembic upgrade head` no banco do DATABASE_URL da raiz. Só cria/atualiza as tabelas
// `ai_crew.orch_*` do v4 (versão em `ai_crew.alembic_version_v4`). Chamado pelo
// `pnpm infra:bootstrap`; rode à mão com `pnpm --filter api-ai-squad migrate`.
import { execFileSync } from 'node:child_process';
import { appRoot, buildLocalEnv, syncVenv } from './local-env.mjs';

const env = buildLocalEnv();
const uv = syncVenv();
execFileSync(uv, ['run', 'alembic', 'upgrade', 'head'], { cwd: appRoot, env, stdio: 'inherit' });
