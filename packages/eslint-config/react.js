import base from './index.js';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import aira from './aira-rules.js';

export default [
  ...base,
  {
    files: ['**/*.{ts,tsx,jsx}'],
    plugins: { react, 'react-hooks': reactHooks, aira },
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      // ── Design System rules (aira-rules.js) ───────────────────────────
      'aira/no-direct-tailwind-color': 'error',
      'aira/no-hex-inline': 'error',
      'aira/no-non-token-radius': 'warn',
      'aira/component-pascal-case': 'error',
    },
    settings: { react: { version: 'detect' } },
  },
];
