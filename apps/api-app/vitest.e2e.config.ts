import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import swc from 'unplugin-swc';

// Config separada dos testes e2e: espelha o plugin swc (decorators do NestJS) e
// faz o alias dos pacotes AWS SDK ausentes (mesma abordagem do jest.integration),
// senão o import do AppModule quebra ao resolver esses módulos.
export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
    }),
  ],
  resolve: {
    alias: {
      '@aws-sdk/s3-request-presigner': resolve(
        __dirname,
        'test/integration/mocks/aws-sdk-presigner.mock.ts',
      ),
      '@aws-sdk/cloudfront-signer': resolve(
        __dirname,
        'test/integration/mocks/cloudfront-signer.mock.ts',
      ),
    },
  },
  test: {
    globals: true,
    include: ['test/e2e/**/*.spec.ts'],
    environment: 'node',
    testTimeout: 30000,
    globalSetup: ['./test/e2e/global-setup.ts'],
    setupFiles: ['./test/e2e/load-env.ts'],
  },
});
