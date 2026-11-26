import config from '@aira/eslint-config';

export default [
  ...config,
  {
    ignores: ['cdk.out/**', 'dist/**'],
  },
  {
    files: ['jest.config.js', '*.cjs'],
    languageOptions: {
      globals: {
        module: 'readonly',
        require: 'readonly',
        __dirname: 'readonly',
        process: 'readonly',
      },
    },
  },
];
