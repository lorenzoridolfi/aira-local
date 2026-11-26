#!/usr/bin/env node
/**
 * Traduz o `coverage/lcov.info` do apps/web para o número que o SonarQube publica.
 *
 * POR QUE EXISTE: o `text-summary` do vitest imprime linhas e ramos SEPARADOS
 * (`Lines 74.2% / Branches 66.4%`), e nenhum dos dois é a métrica do gate. O Sonar
 * calcula UM quociente:
 *
 *     coverage = (linhas cobertas + condições cobertas)
 *                ────────────────────────────────────────
 *                (linhas a cobrir  + condições a cobrir)
 *
 * Sem esta tradução não há como saber, antes de abrir MR, se uma onda de testes cruza
 * o corte de 80% — e o veredito real só aparece depois de merge em `homolog`, única
 * origem das análises do sonarlab (merge em `develop` NÃO dispara análise). Uma volta
 * do ciclo custa um merge; esta conta custa 200 ms.
 *
 * ⚠️ O FILTRO `src/` É A PARTE QUE IMPORTA — e é o erro que este script existe para não
 * deixar acontecer de novo. O `lcov.info` gerado em `apps/web` inclui
 * `packages/aira-ui/**`, porque o alias `@aira/ui` do `vitest.config.ts` resolve para
 * `node_modules/@aira/ui/src`, que é link para `packages/aira-ui/src`. O Sonar NÃO vê
 * esses arquivos: o scanner roda com working dir em `apps/web` e `sonar.sources=src`,
 * então `packages/aira-ui/...` cairia em `apps/web/packages/...`, que não existe.
 *
 * Medido em 2026-08-04, `develop` @ d624a7eb, suíte completa:
 *
 *   incluindo packages/  →  70,59%   (ERRADO: 1.504 elementos a 61,9% que o Sonar ignora)
 *   só src/              →  71,21%   ✅
 *   painel sonarlab      →  71,90%
 *
 * O viés residual (−0,69 pt) vem de o v8 e o Sonar não contarem ramo da mesma forma.
 * É conservador — quem mede 80,7% aqui não chega ao painel com menos de 80%.
 *
 * ⚠️ O viés é UM ponto de calibração, de UMA análise. Se a distância medida numa análise
 * futura divergir em mais de 0,5 pt, refaça a conversão antes de confiar na meta local.
 *
 * Uso:
 *   pnpm --filter web run test:coverage        # gera o lcov (é o insumo)
 *   node scripts/dev/web-coverage-report.mjs
 *   node scripts/dev/web-coverage-report.mjs --top=40      # fila de trabalho
 *   node scripts/dev/web-coverage-report.mjs --all         # inclui packages/ (diagnóstico)
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LCOV = join(REPO_ROOT, 'apps', 'web', 'coverage', 'lcov.info');

/** Calibração de 2026-08-04 — ver cabeçalho. */
const CALIBRACAO = {
  data: '2026-08-04',
  localMedido: 71.21,
  painelMedido: 71.9,
  get vies() {
    return this.localMedido - this.painelMedido;
  },
};
const ALVO_PAINEL = 80.0;

const args = process.argv.slice(2);
const top = Number((args.find((a) => a.startsWith('--top=')) ?? '--top=0').split('=')[1]);
const incluirTudo = args.includes('--all');

if (!existsSync(LCOV)) {
  console.error('[web-coverage] ERRO: apps/web/coverage/lcov.info não existe.');
  console.error('[web-coverage] Rode antes: pnpm --filter web run test:coverage');
  console.error('[web-coverage] Medir sem o relatório daria 0% e pareceria uma regressão.');
  process.exit(1);
}

/**
 * Lê o lcov e devolve um registro por arquivo.
 *
 * Só interessam 4 chaves: LF/LH (linhas encontradas/atingidas) e BRF/BRH (ramos). O
 * lcov também traz FNF/FNH (funções), que o Sonar NÃO usa na métrica `coverage` — somar
 * funções aqui inflaria o número contra o painel.
 */
function lerLcov(caminho) {
  const arquivos = [];
  let atual = null;
  for (const linha of readFileSync(caminho, 'utf8').split('\n')) {
    const [chave, ...resto] = linha.trim().split(':');
    const valor = resto.join(':');
    if (chave === 'SF') {
      atual = { path: valor.replace(/\\/g, '/'), LF: 0, LH: 0, BRF: 0, BRH: 0 };
      arquivos.push(atual);
    } else if (atual && (chave === 'LF' || chave === 'LH' || chave === 'BRF' || chave === 'BRH')) {
      atual[chave] += Number(valor);
    }
  }
  return arquivos;
}

const todos = lerLcov(LCOV);
// O corte que espelha `sonar.sources=src` — ver o ⚠️ do cabeçalho.
const doSonar = incluirTudo ? todos : todos.filter((f) => f.path.startsWith('src/'));
const foraDoSonar = todos.length - doSonar.length;

const elementos = (f) => f.LF + f.BRF;
const cobertos = (f) => f.LH + f.BRH;
const soma = (lista, fn) => lista.reduce((acc, f) => acc + fn(f), 0);

const T = soma(doSonar, elementos);
const H = soma(doSonar, cobertos);
const pct = (H / T) * 100;

const metaLocal = ALVO_PAINEL + CALIBRACAO.vies;
const faltam = Math.max(0, Math.ceil((metaLocal / 100) * T - H));

const fmt = (n, casas = 2) => n.toFixed(casas).replace('.', ',');

console.log('');
console.log(`  Cobertura (fórmula do Sonar)   ${fmt(pct)}%`);
console.log(`  Linhas                         ${fmt((soma(doSonar, (f) => f.LH) / soma(doSonar, (f) => f.LF)) * 100)}%`);
console.log(`  Ramos                          ${fmt((soma(doSonar, (f) => f.BRH) / soma(doSonar, (f) => f.BRF)) * 100)}%`);
console.log(`  Elementos                      ${H} cobertos de ${T}  (${T - H} descobertos)`);
console.log(`  Arquivos                       ${doSonar.length}${incluirTudo ? '' : `  (${foraDoSonar} fora de src/ ignorados, como o Sonar faz)`}`);
console.log('');
console.log(`  Meta local ${fmt(metaLocal)}%  ≡  ${fmt(ALVO_PAINEL, 1)}% no painel`);
console.log(`  Viés ${fmt(CALIBRACAO.vies)} pt, calibrado em ${CALIBRACAO.data} (local ${fmt(CALIBRACAO.localMedido)}% × painel ${fmt(CALIBRACAO.painelMedido, 1)}%)`);
console.log(
  faltam > 0
    ? `  FALTAM ${faltam} elementos para a meta`
    : `  META ATINGIDA (${fmt(pct - metaLocal)} pt de folga)`,
);
console.log('');

if (top > 0) {
  const fila = doSonar
    .map((f) => ({ path: f.path, desc: elementos(f) - cobertos(f), tot: elementos(f) }))
    .filter((f) => f.desc > 0)
    .sort((a, b) => b.desc - a.desc)
    .slice(0, top);
  console.log(`  Fila de trabalho — ${top} arquivos com mais elementos descobertos:`);
  console.log('');
  let acumulado = 0;
  for (const [i, f] of fila.entries()) {
    acumulado += f.desc;
    const cob = ((f.tot - f.desc) / f.tot) * 100;
    console.log(
      `  ${String(i + 1).padStart(3)}  ${String(f.desc).padStart(4)} desc  ${fmt(cob, 1).padStart(5)}%  ${f.path}   (acum ${acumulado})`,
    );
  }
  console.log('');
}
