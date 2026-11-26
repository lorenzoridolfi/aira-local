import { ensureVenv, alembic, runInVenv } from './venv-utils.mjs';

// Wrapper cross-platform das migrations Alembic — o equivalente Node do `migrate.sh`,
// que é `sh` e por isso exige Git Bash/WSL no Windows. Este roda igual em Linux, macOS e
// Windows (PowerShell/cmd incluídos) e resolve o binário pelo layout certo da venv
// (`bin/alembic` vs `Scripts/alembic.exe`, via venv-utils). É o caminho recomendado no
// DEV; o `migrate.sh` continua sendo o passo do job de deploy/CI, que roda em Linux e
// não tem Node garantido no runner.
//
// Como no `.sh`, isto NÃO roda no boot do ASGI: é passo separado, ANTES de o serviço
// subir. Sem args faz `upgrade head` (idempotente); args extras passam direto pro
// alembic — via pnpm, depois de `--`:
//
//   pnpm --filter api-ai-squad-old migrate                      # upgrade head
//   pnpm --filter api-ai-squad-old migrate -- current           # revisão aplicada
//   pnpm --filter api-ai-squad-old migrate -- downgrade base    # reverte
//
// O `--` inicial é descartado: o pnpm o repassa LITERALMENTE para o script
// (`node scripts/migrate.mjs "--" "current"`), e ele chegaria ao alembic como argumento.
// Hoje o argparse o absorve como fim-de-opções, mas contar com isso é frágil — e um
// `--` sozinho não é comando de migration em hipótese nenhuma.
const args = process.argv.slice(2).filter((arg, i) => !(i === 0 && arg === '--'));

ensureVenv();
// cwd é a raiz do app (runInVenv), onde vivem alembic.ini + alembic/.
runInVenv(alembic, args.length ? args : ['upgrade', 'head']);
