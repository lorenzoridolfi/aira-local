// Suíte unitária com cobertura, para alimentar o `sonar.python.coverage.reportPaths` do
// sonar-project.properties (Cobertura XML em `coverage.xml`, caminhos RELATIVOS pelo
// `relative_files` do pyproject.toml — sem ele o XML traz caminhos absolutos do host, que
// não existem no container do scanner, e o Sonar publica 0,0% com o arquivo presente).
//
// Só `tests/unit`: integration e e2e sobem Postgres/Redis por testcontainers (Docker), e
// cobertura nunca justifica depender disso no CodeBuild nem no `pnpm sonar:scan`.
//
// Usado pelo buildspec (pré-build do CodeBuild API-SQUAD) e por
// `pnpm --filter api-ai-squad run test:coverage`. Só builtins do Node.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = join(import.meta.dirname, '..');
const XML = join(root, 'coverage.xml');
const python = join(root, '.venv', 'bin', 'python');

// O venv é do uv (uv.lock). Sem ele, cria com as dependências de dev — é o caso do CodeBuild,
// que instala o uv no `install` e chega aqui com o checkout limpo.
if (!existsSync(python)) {
  const sync = spawnSync('uv', ['sync', '--frozen'], { cwd: root, stdio: 'inherit' });
  if (sync.error || sync.status !== 0) {
    console.error('[test-coverage] ERRO: .venv ausente e `uv sync --frozen` falhou.');
    console.error('[test-coverage]   Instale o uv (https://docs.astral.sh/uv/) e rode de novo.');
    process.exit(1);
  }
}

// mtime ANTES: distingue "relatório novo" de "relatório velho no disco". Sem isso uma
// suíte que morre na coleta deixaria o XML anterior e a análise publicaria cobertura de
// OUTRO código.
const antes = existsSync(XML) ? statSync(XML).mtimeMs : 0;

const { status } = spawnSync(
  python,
  ['-m', 'pytest', 'tests/unit', '-q', '--cov=app', '--cov-report=xml:coverage.xml', '--cov-report=term'],
  { cwd: root, stdio: 'inherit' }
);

const novo = existsSync(XML) && statSync(XML).mtimeMs > antes;

if (status !== 0 && novo) {
  // Seguir é decisão: o deploy não cai por qualidade, e o pytest-cov grava o relatório
  // mesmo com teste vermelho. A baseline da suíte unitária é ZERO falhas — qualquer falha
  // aqui é regressão, não ruído conhecido.
  console.log('');
  console.log('[test-coverage] ⚠️ A SUÍTE FALHOU — a cobertura foi gerada e a análise segue,');
  console.log('[test-coverage]   mas a baseline é 0 falhas. Role para cima: o resumo do pytest lista o que quebrou.');
  process.exit(0);
}

if (status !== 0) {
  console.error('');
  console.error('[test-coverage] ERRO: a suíte falhou e nenhum coverage.xml novo foi gerado');
  console.error('[test-coverage]   (provável falha na coleta). Veja o erro acima.');
  process.exit(1);
}

console.log(`[test-coverage] coverage.xml gerado em ${XML}`);
