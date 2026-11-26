import type { Config } from 'jest';

const config: Config = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: 'test/integration/.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: 'tsconfig.integration.json' }],
  },
  testEnvironment: 'node',
  globalSetup: './test/integration/setup.ts',
  globalTeardown: './test/integration/teardown.ts',
  testTimeout: 30000,
  setupFiles: ['./test/integration/load-env.ts'],
  moduleNameMapper: {
    // Pacotes AWS SDK ausentes no ambiente de teste — mocados para não bloquear o AppModule
    '@aws-sdk/s3-request-presigner':
      '<rootDir>/test/integration/mocks/aws-sdk-presigner.mock.ts',
    '@aws-sdk/cloudfront-signer':
      '<rootDir>/test/integration/mocks/cloudfront-signer.mock.ts',
  },
};

export default config;
