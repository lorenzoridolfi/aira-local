import { ensureVenv, alembic, runInVenv } from './venv-utils.mjs';

// Wrapper cross-platform das migrations Alembic, no mesmo desenho do `migrate.mjs` da
// api-ai-squad. Resolve o binário pelo layout certo da venv (`bin/alembic` vs
// `Scripts/alembic.exe`, via venv-utils) e roda igual em Linux, macOS e Windows.
//
// Existe porque o `pnpm dev` daqui sobe SÓ o uvicorn: o `alembic upgrade head` vive no
// `entrypoint.sh`, que só é executado no container. Em máquina de dev o schema `personas`
// nunca era criado, e o app subia normalmente para só quebrar no primeiro SELECT com
// `UndefinedTableError: relation "personas.grupos_persona" does not exist`.
//
// Continua sendo passo SEPARADO, antes de o serviço subir — não roda no boot do ASGI.
// Sem args faz `upgrade head` (idempotente); args extras passam direto pro alembic —
// via pnpm, depois de `--`:
//
//   pnpm --filter api-personas-sinteticas-quali migrate                    # upgrade head
//   pnpm --filter api-personas-sinteticas-quali migrate -- current         # revisão aplicada
//   pnpm --filter api-personas-sinteticas-quali migrate -- downgrade base  # reverte
//
// O `--` inicial é descartado: o pnpm o repassa LITERALMENTE para o script
// (`node scripts/migrate.mjs "--" "current"`), e ele chegaria ao alembic como argumento.
// Hoje o argparse o absorve como fim-de-opções, mas contar com isso é frágil — e um
// `--` sozinho não é comando de migration em hipótese nenhuma.
const args = process.argv.slice(2).filter((arg, i) => !(i === 0 && arg === '--'));

ensureVenv();
// cwd é a raiz do app (runInVenv), onde vivem alembic.ini + alembic/. O env_file do
// pydantic-settings e o `script_location` do alembic.ini são relativos a ela.
runInVenv(alembic, args.length ? args : ['upgrade', 'head']);
