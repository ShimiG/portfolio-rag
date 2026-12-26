import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', '.cache/**', 'dist/**', 'src/**/vendor/**'] },
  js.configs.recommended,
  {
    // Build scripts, eval and tests run in Node.
    files: ['scripts/**/*.js', 'eval/**/*.js', 'tests/**/*.js', '*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    // The retriever and widget run in the visitor's browser.
    files: ['src/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];
