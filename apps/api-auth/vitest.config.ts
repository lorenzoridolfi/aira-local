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
    env: {
      REDIS_URL: 'redis://localhost:6379',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: 'coverage',
      // ⚠️ ESTE RECORTE ANDA JUNTO COM O `sonar-project.properties` DESTA PASTA.
      // O `sonar.sources=src` de lá define o denominador do painel; se o `include`
      // daqui divergir, o número medido na máquina deixa de prever o publicado — e a
      // condição `coverage < 80` do gate é cobrada sobre o número DELES, não o nosso.
      //
      // Os `*.spec.ts` saem daqui porque o Sonar os trata como TESTE
      // (`sonar.test.inclusions`), não como fonte. `main.ts` e os `*.module.ts`
      // continuam medidos aqui de propósito: lá eles saem por
      // `sonar.coverage.exclusions`, e ver o número dos dois jeitos é o que permite
      // conferir a exclusão em vez de confiar nela.
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      // Grava o lcov mesmo com a suíte vermelha: no CI o passo de cobertura é não
      // bloqueante, e uma falha pontual não deve zerar a cobertura publicada.
      reportOnFailure: true,
    },
  },
});
