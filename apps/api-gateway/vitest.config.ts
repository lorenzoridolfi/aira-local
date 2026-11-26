import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // Os specs exercitam de propósito os caminhos de erro (sem token, upstream fora, upload
    // grande demais), e o logger do Fastify despejava cada um como `"level":"error"` no log do
    // CodeBuild — com a suíte verde, parecia quebra. `fatal` (e não `silent`, que o EnvSchema
    // nem aceita) cala esse ruído sem esconder um fatal de verdade. Não sobrescreve um
    // LOG_LEVEL já exportado no shell, para depurar um spec com `LOG_LEVEL=debug pnpm test`.
    env: { LOG_LEVEL: process.env.LOG_LEVEL ?? 'fatal' },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: 'coverage',
      // include/exclude ficam AQUI, não na linha de comando: o buildspec do CodeBuild e o
      // harness local (`pnpm sonar:scan --target=api-gateway`) precisam produzir o MESMO
      // lcov. Com as listas só em flags, cada chamada mediria um conjunto diferente de
      // arquivos e a cobertura publicada dependeria de quem invocou.
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      // ⚠️ Sem isto, suíte vermelha NÃO gera lcov parcial — não gera lcov nenhum, e o
      // scanner publica 0,0% em vez de uma queda de alguns pontos, mandando o diagnóstico
      // para o lugar errado. Medido no api-app (MR !308); o apps/web já tinha.
      reportOnFailure: true,
    },
  },
});
