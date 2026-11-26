import { existsSync, statSync } from 'fs';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { ensureVenv, python } from './venv-utils.mjs';

// Suíte com cobertura, para alimentar o `sonar.python.coverage.reportPaths` do
// sonar-project.properties. O formato (Cobertura XML) e os caminhos RELATIVOS vêm de
// `[tool.coverage.run]` no pyproject.toml — ver o comentário de lá sobre o 0,0% silencioso.
//
// `-m "not pg"` DEIXOU DE SER INCONDICIONAL (2026-08-04). Motivo, medido: os 16 arquivos de
// tests/integration/ são, sem exceção, `pytestmark = pytest.mark.pg`. Com o filtro sempre
// ligado, 78 dos 398 testes eram descartados justamente no passo que alimenta o Sonar, e a
// cobertura publicada ficava em 67,6% — abaixo do gate de 80% — enquanto a suíte COMPLETA
// mede 85,9%. Não faltava teste: faltava rodá-los.
//
// A regra agora é: roda a suíte completa QUANDO há um banco descartável em
// PERSONAS_QUALI_TEST_DB; senão, mantém o filtro. Isso preserva os dois usos:
//   - CI (buildspec.yml sobe um postgres:16 descartável e define a variável) -> suíte completa
//   - dev local sem banco                                                    -> `-m "not pg"`
//
// A guarda anti-RDS continua sendo camada REDUNDANTE, não a única: tests/integration/conftest.py
// já recusa um host com "rds.amazonaws.com". Mas o fixture `prepared_db` faz
// `DROP SCHEMA personas CASCADE` e `TRUNCATE public.users, public.mjv_customer_assignments`, e o
// `.env` do checkout resolve DATABASE_URL para o RDS de dev (ver
// feedback_dotenv_vaza_no_harness_subprocess) — o erro deste lado é irreversível, então a guarda
// vale aqui TAMBÉM, e antes de gastar um único teste. Mesma política do api-ai-squad com o
// schema `crew`.

const root = join(import.meta.dirname, '..');
const XML = join(root, 'coverage.xml');

const bancoDeTeste = process.env.PERSONAS_QUALI_TEST_DB;

if (bancoDeTeste?.includes('rds.amazonaws.com')) {
  console.error('');
  console.error('[test-coverage] ERRO: PERSONAS_QUALI_TEST_DB aponta para um RDS — recusado.');
  console.error('[test-coverage]   O fixture `prepared_db` faz DROP SCHEMA personas CASCADE e');
  console.error('[test-coverage]   TRUNCATE public.users. Use um banco DESCARTÁVEL.');
  process.exit(1);
}

// Sem banco não é erro — é o modo do dev local. O que seria erro é cair aqui em SILÊNCIO
// quando o CI achava que ia rodar a suíte completa; por isso o modo escolhido é impresso.
const comPg = Boolean(bancoDeTeste);
console.log(
  comPg
    ? '[test-coverage] PERSONAS_QUALI_TEST_DB definida — rodando a suíte COMPLETA (com `pg`).'
    : '[test-coverage] sem PERSONAS_QUALI_TEST_DB — rodando com `-m "not pg"` (cobertura PARCIAL).'
);

ensureVenv();

// mtime ANTES: é o que distingue "relatório novo" de "relatório velho no disco".
// Sem isso uma suíte que morre na coleta deixaria o XML da execução anterior e a
// análise publicaria cobertura de OUTRO código.
const antes = existsSync(XML) ? statSync(XML).mtimeMs : 0;

const { status } = spawnSync(
  python,
  [
    '-m',
    'pytest',
    'tests',
    '-q',
    ...(comPg ? [] : ['-m', 'not pg']),
    '--cov=src',
    '--cov-report=xml:coverage.xml',
    '--cov-report=term',
  ],
  { cwd: root, stdio: 'inherit' }
);

const novo = existsSync(XML) && statSync(XML).mtimeMs > antes;

if (status !== 0 && novo) {
  // O Sonar mede cobertura, não o veredito da suíte. Abortar por causa de falhas de teste
  // tornaria a análise inutilizável na primeira regressão; o pytest-cov grava o relatório
  // mesmo com teste vermelho. O que NÃO se aceita é analisar com XML velho (guarda acima).
  console.log('');
  console.log('[test-coverage] ⚠️  a suíte falhou, mas a cobertura FOI gerada — seguindo.');
  console.log('[test-coverage]     o Sonar mede cobertura, não o resultado da suíte.');
  process.exit(0);
}

if (status !== 0) {
  console.error('');
  console.error('[test-coverage] ERRO: a suíte falhou e nenhum coverage.xml novo foi gerado.');
  console.error('[test-coverage]   Provável falha na COLETA. Analisar agora publicaria');
  console.error('[test-coverage]   cobertura de outro código, ou 0,0%. Veja o erro acima.');
  process.exit(1);
}

console.log(`[test-coverage] coverage.xml gerado em ${XML}`);
process.exit(0);
