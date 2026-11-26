import { join } from 'path';
import { spawnSync } from 'child_process';
import { ensureVenv, binDir, python, runInVenv } from './venv-utils.mjs';

ensureVenv();

// Lint ANTES da suíte, e de propósito: o `ruff` roda em ~1 s contra os ~35 s do
// pytest, então quem quebrou uma regra descobre imediatamente em vez de no fim.
//
// POR QUE ELE ESTÁ AQUI: até 2026-08-16 este serviço não tinha linter nenhum, e o
// preço foram três ondas seguidas em que o rastro de um refactor (variável órfã,
// parâmetro que ninguém usa) só apareceu depois do build de `homolog` — horas depois
// do commit. Duas dessas órfãs eram `NameError` de verdade, em ramos vivos do motor
// v2, que o Sonar publicava como `bugs = 0`.
//
// O binário sai do VENV, não do PATH do host: é o que garante a versão fixada em
// `requirements-dev.txt`. Regra nova em versão nova acende achado que ninguém pediu.
//
// Aqui o lint REPROVA (exit ≠ 0) — local é onde deve doer. No CI o passo equivalente
// é apenas um aviso, seguindo a política do resto do `buildspec.yml`.
const lint = spawnSync(join(binDir, 'ruff'), ['check', 'src'], { stdio: 'inherit' });
if (lint.status !== 0) {
  console.error(
    '\n[test] O ruff reprovou. Corrija acima; a suíte NÃO rodou.\n' +
      '       Config e o porquê de cada regra: ruff.toml.',
  );
  process.exit(lint.status ?? 1);
}

// Suíte inteira do protótipo: roda o pipeline de fases com o provider `stub`
// (determinístico, offline) e persiste em SQLite temporário — sem rede, sem
// Postgres, sem Docker. Roda em qualquer máquina e em CI.
runInVenv(python, ['-m', 'pytest', 'tests', '-q']);
