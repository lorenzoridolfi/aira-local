#!/usr/bin/env node
/**
 * Piso de cobertura do lcov — diagnóstico, NÃO bloqueio.
 *
 * POR QUE EXISTE: em 2026-08-05 o `Aira-Plataform-Dev-Api-App` publicou `coverage` 59,0%
 * com a suíte inteira verde no repositório. A causa não era falta de teste: o CI não rodava
 * `prisma generate`, 31 arquivos de teste morriam no import, e `reportOnFailure: true`
 * (necessário — sem ele suíte vermelha publica 0,0%) gravava um lcov PARCIAL. O buildspec
 * encadeia a suíte com `|| echo`, então nada no log dizia que o número estava deflacionado.
 * O gate ficava vermelho e a leitura natural — "faltam ~850 unidades de teste" — era falsa.
 *
 * ⛔ ESTE SCRIPT NÃO DECIDE NADA. Ele sai com 0 em qualquer cenário, de propósito: o
 * `sonar-scanner` é requisito primordial do pipeline e roda SEMPRE. Quem detecta a regressão
 * é o próprio gate no painel (uma suíte encolhida deflaciona o `coverage`); o que faltava era
 * DIAGNÓSTICO — dizer, no log e no ponto certo, que o número não é comparável e por quê.
 *
 * `--strict` inverte isso e sai com 1 abaixo do piso. É para uso LOCAL e para a prova por
 * mutação. O buildspec chama SEM `--strict`.
 *
 * ⚠️ A conta é a do Sonar, não a do Vitest: `coverage` do SonarQube é
 * `(linhas + condições cobertas) / (linhas + condições)`, não cobertura de linha. Foi por
 * isso que o painel mostrava 59,0% enquanto o `line_coverage` era 61,2%. Comparar o piso
 * contra o "% Lines" do relatório de texto do Vitest mede a coisa errada.
 *
 * Uso:
 *   node scripts/dev/lcov-floor-check.mjs --lcov=apps/api-app/coverage/lcov.info --piso=75
 *   node scripts/dev/lcov-floor-check.mjs --lcov=... --piso=75 --strict
 *   node scripts/dev/lcov-floor-check.mjs --self-test
 */

import { existsSync, readFileSync } from 'node:fs';

/**
 * Soma os contadores do lcov e devolve a cobertura na fórmula do Sonar.
 *
 * `LF`/`LH` são linhas encontradas/atingidas; `BRF`/`BRH`, ramos. O Sonar chama os ramos de
 * "condições" e os soma às linhas num único quociente.
 */
export function coberturaSonar(textoLcov) {
  const somas = { LF: 0, LH: 0, BRF: 0, BRH: 0 };
  let arquivos = 0;

  for (const linha of textoLcov.split('\n')) {
    const corte = linha.indexOf(':');
    if (corte === -1) continue;
    const chave = linha.slice(0, corte).trim();
    if (chave === 'SF') {
      arquivos += 1;
      continue;
    }
    if (chave in somas) {
      const valor = Number.parseInt(linha.slice(corte + 1), 10);
      if (Number.isFinite(valor)) somas[chave] += valor;
    }
  }

  const total = somas.LF + somas.BRF;
  const cobertas = somas.LH + somas.BRH;
  return {
    arquivos,
    total,
    cobertas,
    // Um lcov sem unidade nenhuma é degenerado; 0% é a leitura honesta e cai abaixo de
    // qualquer piso, que é o comportamento desejado.
    percentual: total === 0 ? 0 : (cobertas / total) * 100,
  };
}

function argumento(nome, padrao) {
  const encontrado = process.argv.find((a) => a.startsWith(`--${nome}=`));
  return encontrado ? encontrado.slice(nome.length + 3) : padrao;
}

function autoTeste() {
  const casos = [
    {
      nome: 'suíte completa fica acima do piso',
      lcov: 'SF:a.ts\nLF:100\nLH:90\nBRF:100\nBRH:70\nend_of_record\n',
      piso: 75,
      esperado: { percentual: 80, abaixo: false, arquivos: 1 },
    },
    {
      nome: 'suíte encolhida cai abaixo do piso',
      lcov: 'SF:a.ts\nLF:100\nLH:60\nBRF:100\nBRH:55\nend_of_record\n',
      piso: 75,
      esperado: { percentual: 57.5, abaixo: true, arquivos: 1 },
    },
    {
      nome: 'lcov vazio conta como 0% e dispara',
      lcov: '',
      piso: 75,
      esperado: { percentual: 0, abaixo: true, arquivos: 0 },
    },
    {
      nome: 'a conta soma condições às linhas (não é cobertura de linha)',
      // 90% de linha, 50% de ramo -> 70% no Sonar. Um piso de 75 tem de pegar isto.
      lcov: 'SF:a.ts\nLF:100\nLH:90\nBRF:100\nBRH:50\nend_of_record\n',
      piso: 75,
      esperado: { percentual: 70, abaixo: true, arquivos: 1 },
    },
  ];

  let falhas = 0;
  for (const caso of casos) {
    const r = coberturaSonar(caso.lcov);
    const abaixo = r.percentual < caso.piso;
    const ok =
      Math.abs(r.percentual - caso.esperado.percentual) < 0.01 &&
      abaixo === caso.esperado.abaixo &&
      r.arquivos === caso.esperado.arquivos;
    if (!ok) falhas += 1;
    console.log(
      `  ${ok ? 'OK  ' : 'FALHA'}  ${caso.nome} — ${r.percentual.toFixed(1)}% ` +
        `(esperado ${caso.esperado.percentual}%, abaixo=${caso.esperado.abaixo})`
    );
  }

  console.log(`\n[lcov-floor-check] ${casos.length - falhas}/${casos.length} OK.`);
  process.exit(falhas === 0 ? 0 : 1);
}

if (process.argv.includes('--self-test')) autoTeste();

const caminho = argumento('lcov', 'apps/api-app/coverage/lcov.info');
const piso = Number.parseFloat(argumento('piso', '75'));
const estrito = process.argv.includes('--strict');

if (!existsSync(caminho)) {
  console.log(
    `[lcov-floor-check] AVISO GRAVE: ${caminho} nao existe. A analise vai publicar 0,0% de ` +
      `cobertura e sobrescrever a medicao anterior.`
  );
  process.exit(estrito ? 1 : 0);
}

const r = coberturaSonar(readFileSync(caminho, 'utf8'));
const rotulo = `${r.percentual.toFixed(1)}% (${r.cobertas}/${r.total} unidades em ${r.arquivos} arquivos)`;

if (r.percentual >= piso) {
  console.log(`[lcov-floor-check] cobertura ${rotulo} — acima do piso de ${piso}%.`);
  process.exit(0);
}

console.log(
  `[lcov-floor-check] AVISO GRAVE: cobertura ${rotulo}, ABAIXO do piso de ${piso}%.\n` +
    `  O numero desta analise NAO e comparavel com o da anterior — trate-o como suspeito\n` +
    `  ANTES de concluir que falta teste. Causas ja observadas neste projeto, em ordem:\n` +
    `    1. arquivos de teste que morrem no IMPORT (a suite nem chega a asserir).\n` +
    `       Procure "Cannot find module" acima; a causa historica foi o Prisma Client\n` +
    `       nao gerado, que sozinho derrubou 31 arquivos e 20 pontos de cobertura.\n` +
    `    2. Postgres de teste que nao subiu — integracao e e2e caem juntas.\n` +
    `    3. migrate deploy que falhou — mesma consequencia do item 2.\n` +
    `  Confira quantos arquivos de teste PASSARAM no log da suite, acima.`
);

// `exit 0` fora do modo estrito NAO e descuido: ver o cabecalho. O scanner roda sempre.
process.exit(estrito ? 1 : 0);
