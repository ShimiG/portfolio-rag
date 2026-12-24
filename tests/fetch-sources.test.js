import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchSources } from '../scripts/fetch-sources.js';
import { OWNER } from '../config.js';

let tmp;
let baseUrl;
let outDir;

const git = (args, cwd) => execFileSync('git', args, { cwd, stdio: 'pipe' });

/** Creates a bare fixture repository at <tmp>/<OWNER>/<name>.git from a file map. */
async function makeRepo(name, files) {
  const work = path.join(tmp, 'work', name);
  for (const [p, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(work, p)), { recursive: true });
    await fs.writeFile(path.join(work, p), content);
  }
  git(['init', '-q', '-b', 'main'], work);
  git(['add', '-A'], work);
  git(['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'fixture'], work);
  const bare = path.join(tmp, OWNER, `${name}.git`);
  git(['clone', '-q', '--bare', work, bare]);
  // Partial clone over file:// needs the server side to allow filters.
  git(['config', 'uploadpack.allowFilter', 'true'], bare);
}

before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-fetch-test-'));
  baseUrl = pathToFileURL(tmp).href;
  outDir = path.join(tmp, 'out');
  await makeRepo('alpha', {
    'README.md': '# Alpha\n',
    'PROJECT_FAQ.md': '## Overview\nAlpha is a test.\n',
    'docs/guide.md': 'guide\n',
    'docs/history/chat.md': 'internal planning chat\n',
    'docs/secrets.md': 'about secrets\n',
    '.env': 'TOKEN=not-a-real-value\n',
    'src/index.js': 'console.log("code");\n',
    'client/README.md': 'nested readme\n',
  });
  await makeRepo('beta', { 'README.md': '# Beta\n' });
  await makeRepo('leaky', { 'README.md': `token ghp_${'b'.repeat(36)}\n` });
  await makeRepo('site', { 'docs/index.html': '<article id="alpha"></article>\n', 'docs/app.js': '' });
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

const projects = [
  { id: 'alpha', name: 'Alpha', repo: 'alpha', aliases: [], include: ['README.md', 'PROJECT_FAQ.md', 'docs/**/*.md', '.env', 'src/**/*.js'] },
  { id: 'beta', name: 'Beta', repo: 'beta', aliases: [], include: ['README.md', 'PROJECT_FAQ.md'] },
];
const portfolio = { repo: 'site', page: 'docs/index.html' };

test('fetches only included documents and drops excluded paths', async () => {
  const manifest = await fetchSources({ baseUrl, outDir, projects, portfolio });
  const alpha = manifest.projects.find((p) => p.id === 'alpha');
  assert.deepEqual(alpha.files.map((f) => f.path), ['PROJECT_FAQ.md', 'README.md', 'docs/guide.md']);

  // Excluded files must not exist anywhere in the output.
  const written = await fs.readdir(path.join(outDir, 'alpha'), { recursive: true });
  for (const banned of ['.env', path.join('src', 'index.js'), path.join('docs', 'history'), path.join('docs', 'secrets.md'), path.join('client', 'README.md')]) {
    assert.ok(!written.includes(banned), `${banned} reached the output`);
  }
  // Sparse checkout means code was not even downloaded into the working tree.
  assert.ok(alpha.skipped.every((s) => s.path !== 'client/README.md'));
});

test('records commit and source URL for each file', async () => {
  const manifest = await fetchSources({ baseUrl, outDir, projects, portfolio });
  const alpha = manifest.projects.find((p) => p.id === 'alpha');
  assert.match(alpha.commit, /^[0-9a-f]{40}$/);
  assert.equal(alpha.files[1].sourceUrl, `https://github.com/${OWNER}/alpha/blob/${alpha.commit}/README.md`);
  assert.deepEqual(manifest.portfolio.files.map((f) => f.path), ['docs/index.html']);
});

test('reports a missing FAQ without failing', async () => {
  const manifest = await fetchSources({ baseUrl, outDir, projects, portfolio });
  assert.deepEqual(manifest.missingFaq, ['beta']);
});

test('stops the build when a document contains a credential', async () => {
  const leaky = [{ id: 'leaky', name: 'Leaky', repo: 'leaky', aliases: [], include: ['README.md'] }];
  await assert.rejects(
    fetchSources({ baseUrl, outDir, projects: leaky, portfolio: null }),
    (err) => err.message.includes('GitHub token') && !err.message.includes('ghp_'),
  );
});
