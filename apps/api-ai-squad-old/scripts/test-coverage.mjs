import { existsSync, statSync } from 'fs';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { ensureVenv, python } from './venv-utils.mjs';

// Suíte com cobertura, para alimentar o `sonar.python.coverage.reportPaths` do
// sonar-project.properties. O formato (Cobertura XML) e os caminhos RELATIVOS vêm do
// .coveragerc — ver o comentário de lá sobre o 0,0% silencioso.
//
// Roda a suíte default, SEM `-m pg`. Isto é deliberado e não é conforto: o fixture
// `prepared_db` faz `DROP SCHEMA crew CASCADE`, e o AWS Secret Manager VENCE a
// `AI_SQUAD_TEST_DB` na resolução da URL — um `-m pg` aqui poderia apagar o schema do
// RDS de dev. Cobertura nunca justifica esse risco.

const root = join(import.meta.dirname, '..');
const XML = join(root, 'coverage.xml');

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
    '--cov=src',
    '--cov-report=xml:coverage.xml',
    '--cov-report=term',
  ],
  { cwd: root, stdio: 'inherit' }
);

const novo = existsSync(XML) && statSync(XML).mtimeMs > antes;

if (status !== 0 && novo) {
  // Seguir com a análise é DECISÃO (D4 do design): o deploy não cai por qualidade, e o
  // pytest-cov grava o relatório mesmo com teste vermelho. O que NÃO se aceita é analisar
  // com XML velho — daí o `novo`.
  //
  // A BASELINE DO GATE DEFAULT É ZERO. Qualquer falha aqui é regressão, não ruído
  // conhecido. Este bloco já afirmou "baseline conhecida (22)" por meses depois de as 22
  // falhas ambientais terem sido removidas (31/07): a mensagem mandava comparar contra um
  // número que não existia mais, e imprimia "(22)" ao lado de 65 falhas reais. Se um dia
  // voltar a existir baseline não-zero, mude o número AQUI e em .specs/codebase/TESTING.md.
  const BASELINE = 0;
  console.log('');
  console.log('╔════════════════════════════════════════════════════════════════════╗');
  console.log('║  ⚠️  A SUÍTE FALHOU — a análise segue, mas isto NÃO é normal.      ║');
  console.log('╠════════════════════════════════════════════════════════════════════╣');
  console.log(`║  baseline esperada: ${String(BASELINE).padEnd(47)}║`);
  console.log('║  a cobertura FOI gerada, então o Sonar recebe dado válido.         ║');
  console.log('║  o passo é não-bloqueante por decisão (D4) — o build segue verde.  ║');
  console.log('║  role para cima: o resumo do pytest lista o que quebrou.           ║');
  console.log('╚════════════════════════════════════════════════════════════════════╝');
  console.log('');
  process.exit(0);
}

if (status !== 0) {
  console.error('');
  console.error('[test-coverage] ERRO: a suíte falhou e nenhum coverage.xml novo foi gerado.');
  console.error('[test-coverage]   Provável falha na COLETA (o serviço é fail-loud: ~28 envs');
  console.error('[test-coverage]   obrigatórias). Analisar agora publicaria cobertura de outro');
  console.error('[test-coverage]   código, ou 0,0%. Veja o erro acima.');
  process.exit(1);
}

console.log(`[test-coverage] coverage.xml gerado em ${XML}`);
process.exit(0);
