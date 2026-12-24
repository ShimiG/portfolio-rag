import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPath, findSecrets } from '../scripts/lib/corpus-filter.js';

const include = ['README.md', 'PROJECT_FAQ.md', 'docs/**/*.md'];

test('included Markdown files are allowed', () => {
  assert.deepEqual(checkPath('README.md', include), { allowed: true });
  assert.deepEqual(checkPath('docs/eval/m1-results.md', include), { allowed: true });
});

test('source code is never allowed, even when a glob would match it', () => {
  assert.equal(checkPath('src/index.js', ['**/*']).allowed, false);
  assert.equal(checkPath('docs/example.ts', ['docs/**']).allowed, false);
});

test('secret-like and internal paths are excluded', () => {
  for (const p of [
    '.env',
    'docs/.env.local.md',
    'docs/secrets.md',
    'docs/credentials.md',
    'CLAUDE.md',
    'docs/CLAUDE.md',
    'PLAN.md',
    '.claude/agents/exploiter.md',
    'docs/history/2026-11-07-first-planning-chat.md',
    'docs/eval/m3-progress.md',
    'reports/security/2026-11-08.md',
  ]) {
    assert.equal(checkPath(p, ['**/*', '**/.*', '.*/**']).allowed, false, p);
  }
});

test('paths outside the include list are not allowed', () => {
  assert.equal(checkPath('packages/core/README.md', include).allowed, false);
  assert.equal(checkPath('ROADMAP.md', include).allowed, false);
});

test('README.md in the include list matches only the root file', () => {
  assert.equal(checkPath('client/README.md', ['README.md']).allowed, false);
});

test('known credential formats are detected and named, not echoed', () => {
  const fake = 'ghp_' + 'a'.repeat(36);
  assert.deepEqual(findSecrets(`token: ${fake}`), ['GitHub token']);
  assert.deepEqual(findSecrets('-----BEGIN RSA PRIVATE KEY-----'), ['Private key']);
  assert.deepEqual(findSecrets('Set GITHUB_TOKEN in repository secrets.'), []);
  assert.deepEqual(findSecrets('Keys look like sk-... and are never committed.'), []);
});
