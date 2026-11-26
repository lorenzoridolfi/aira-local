import { defineConfig } from 'vitest/config';

// Cobertura do CI. O que o Sonar lê é o lcov produzido por aqui.
//
// ⚠️ HOJE ESTE ARQUIVO AGREGA UM PROJETO SÓ: `unit`. Ele começou agregando três
// (unit + integração + e2e) e as duas suítes que dependem de Postgres saíram em
// 2026-08-15, a pedido. Elas não foram para uma linha separada do CI: o
// `buildspec.yml` NÃO as executa em lugar nenhum, e nem sobe mais banco. Rodam só
// sob demanda, por `test:integration` e `test:e2e`.
//
// ── Impacto MEDIDO por mutação, antes de cada remoção ────────────────────────
// Mesmo commit, mesma máquina, Postgres pgvector local, só o projeto entrando e
// saindo deste array:
//
//   unit + integração + e2e  ->  147 arq / 1073 testes  ->  statements 85,10%
//   unit + integração        ->  138 arq / 1017 testes  ->  statements 84,54%
//   unit                     ->  129 arq /  964 testes  ->  statements 78,04%
//
// O e2e valia MEIO PONTO (14 linhas em 4 arquivos, nenhum indo a zero).
// A integração vale SEIS PONTOS E MEIO: 185 linhas em 58 arquivos, dos quais
// 47 vão a ZERO — email-templates.controller (-25), verify-credentials.use-case
// (-12), prisma-email-scenario.repository (-11), users.controller (-10).
//
// ✅ RESOLVIDO EM 2026-08-15, E NÃO POR AQUI. Quando as duas suítes saíram, os 78,04%
// ficavam abaixo da condição do gate e isso foi aceito conscientemente. A saída NÃO foi
// devolver um projeto a este array: foram 21 specs unitários novos, que levaram a
// cobertura de 76,1% para **86,6%** na métrica do Sonar (+414 unidades cobertas), sem
// tocar em nenhum arquivo de produção. Os 47 arquivos que ficavam com ZERO cobertura por
// serem exercitados só pela integração foram cobertos direto.
// Ver `.specs/features/sonar-api-app-cobertura-85/`.
//
// ⚠️ Os números da tabela acima seguem válidos como MEDIDA DO QUE CADA SUÍTE ACRESCENTA,
// mas a base mudou: aqueles 78,04% eram da suíte unitária de antes da onda.
//
// ── Se você veio reintroduzir um projeto aqui ────────────────────────────────
// ⚠️ COBERTURA JÁ NÃO É MOTIVO. Reintroduzir `integration` devolveria ~6,5 pt que hoje
// não fazem falta; o motivo legítimo é outro — ela é a única prova de que as queries
// batem no schema real. Reintroduzir `e2e` nunca foi sobre cobertura: 6 dos 9 specs são
// de AUTORIZAÇÃO, e o que se perde sem eles é sinal de regressão de guard.
// Em qualquer um dos dois casos, o bloco do Postgres precisa voltar ao `buildspec.yml`:
// ele foi removido de lá junto com as suítes, e nenhuma das duas sobe sem banco.
//
// ⚠️ REDUNDÂNCIA CONHECIDA: com um projeto só, este arquivo produz o MESMO
// relatório que `vitest.config.ts` — os blocos `coverage` são idênticos, então
// `test:coverage` e `test:coverage:unit` são hoje equivalentes. Mantido assim de
// propósito: o array `projects` é o registro explícito do que saiu e o ponto de
// reintrodução, e o `buildspec.yml` referencia `test:coverage` (marca que a guarda
// `sonar-buildspec-check.mjs` procura).
//
// `vitest.integration.config.ts`, `vitest.e2e.config.ts`, `test/integration/**`,
// `test/e2e/**` e os scripts `test:integration` e `test:e2e` seguem intactos.
export default defineConfig({
  test: {
    // `extends` preserva a config existente (include, setups, pool) e só acrescenta
    // um `name` — sem ele o projeto herda "api-app" do package.json, e o Vitest
    // recusa nomes duplicados assim que um segundo projeto voltar para cá.
    projects: [{ extends: './vitest.config.ts', test: { name: 'unit' } }],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      // Sem isto, UMA falha na suíte apaga o relatório inteiro e o CI publica 0,0%
      // — medido: com as 60 falhas de integração, `coverage/lcov.info` sequer era
      // escrito. Mesma defesa que o apps/web já adota.
      reportOnFailure: true,
      reportsDirectory: 'coverage',
      // Alinhado ao que o Sonar analisa (sonar.sources=src, inclusions src/**/*.ts,
      // exclusions dos specs/tests).
      //
      // ⚠️ `src/**/__tests__/**` NÃO é redundante com o `*.spec.ts` abaixo. Sob `__tests__/`
      // há 8 arquivos que não são spec — fakes e builders — e o glob de spec não os pega.
      // O `sonar.test.inclusions` do sonar-project.properties remove `src/**/__tests__/**`
      // INTEIRO, então esses 8 entravam no lcov e não no denominador do Sonar: 222 unidades
      // de diferença. Como estavam 88% cobertas (acima da média do projeto), o lcov lia
      // 80,4% onde o Sonar mede 80,0% — decimais que decidem um gate de 80.
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.spec.ts',
        'src/**/*.test.ts',
        'src/**/*.e2e-spec.ts',
        'src/**/__tests__/**',
      ],
    },
  },
});
