import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

// swc é necessário pros decorators do NestJS (@Injectable, @Inject etc.) — ts-jest
// fazia isso antes via emitDecoratorMetadata; aqui o plugin do swc resolve o mesmo.
export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
    }),
  ],
  test: {
    globals: true,
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    // Testes e2e sobem um app Nest completo no beforeAll; sob cobertura
    // (instrumentação v8 + transform swc) o bootstrap ultrapassa os 10s padrão.
    hookTimeout: 30000,
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      // Sem isto, UMA falha na suíte apaga o relatório inteiro e o CI publica 0,0%
      // — medido: com as 60 falhas de integração/e2e, `coverage/lcov.info` sequer
      // era escrito. Mesma defesa que o apps/web já adota.
      reportOnFailure: true,
      reportsDirectory: 'coverage',
      // Alinhado ao que o Sonar analisa (sonar.sources=src, inclusions src/**/*.ts,
      // exclusions dos specs/tests). Sem isto o denominador da cobertura divergiria
      // do conjunto medido no painel.
      // ⚠️ `src/**/__tests__/**` cobre os arquivos de apoio (fakes, builders) que o glob de
      // spec não pega e que o `sonar.test.inclusions` remove. Ver vitest.coverage.config.ts.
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
