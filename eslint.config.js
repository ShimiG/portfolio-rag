import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['**/node_modules/**', '**/.wrangler/**', '.cache/**', 'dist/**', 'src/**/vendor/**'] },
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
    // The answer service runs on Cloudflare Workers.
    files: ['worker/src/**/*.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];
