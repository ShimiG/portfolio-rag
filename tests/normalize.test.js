import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cleanMarkdown, extractOverviews, documentType, normalize } from '../scripts/normalize.js';

const ARTICLE = `
<article class="project" id="alpha" data-repo="ShimiG/alpha">
  <div class="what">
    <p class="label">Open source · MIT</p>
    <h2>Alpha</h2>
    <p>A tool that does one thing.</p>
    <p class="links"><a href="https://github.com/ShimiG/alpha">Repository</a></p>
  </div>
  <div class="how">
    <ol class="pipe"><li><span class="stage">input</span></li><li><span class="stage">output</span></li></ol>
    <p class="pipe-note">Data stays local.</p>
    <ul class="points"><li><strong>Design choice.</strong> Long detail already in the README.</li></ul>
    <p class="stack">Node.js · SQLite</p>
  </div>
</article>`;

test('cleanMarkdown removes comments, badges, images and raw HTML but keeps text', () => {
  const input = '# T\r\n<!-- hidden -->\n[![ci](b.svg)](ci)\n![pic](p.png)\n<p align="center">Kept</p>\n\n\n\nEnd  \n';
  assert.equal(cleanMarkdown(input), '# T\n\nKept\n\nEnd\n');
});

test('extractOverviews keeps description, pipeline and stack, not the design bullets', () => {
  const md = extractOverviews(`<html><body>${ARTICLE}</body></html>`).get('alpha');
  assert.ok(md.includes('## Portfolio overview'));
  assert.ok(md.includes('Alpha: A tool that does one thing.'));
  assert.ok(md.includes('How Alpha works: input -> output.'));
  assert.ok(md.includes('Data stays local.'));
  assert.ok(md.includes('Alpha stack: Node.js, SQLite.'));
  assert.ok(!md.includes('Design choice'));
  assert.ok(!md.includes('Repository'));
});

test('documentType classifies files', () => {
  assert.equal(documentType('PROJECT_FAQ.md'), 'faq');
  assert.equal(documentType('README.md'), 'readme');
  assert.equal(documentType('docs/eval/m1-results.md'), 'doc');
});

let tmp;
before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rag-normalize-test-'));
  const src = path.join(tmp, 'sources');
  await fs.mkdir(path.join(src, 'alpha'), { recursive: true });
  await fs.mkdir(path.join(src, '_portfolio', 'docs'), { recursive: true });
  await fs.writeFile(path.join(src, 'alpha', 'README.md'), '# Alpha\n<!-- x -->\nText\n');
  await fs.writeFile(path.join(src, 'alpha', 'PROJECT_FAQ.md'), '## Overview\nAlpha is a tool.\n');
  await fs.writeFile(path.join(src, '_portfolio', 'docs', 'index.html'), ARTICLE);
  await fs.writeFile(
    path.join(src, 'manifest.json'),
    JSON.stringify({
      projects: [
        {
          id: 'alpha',
          repo: 'alpha',
          files: [
            { path: 'PROJECT_FAQ.md', sourceUrl: 'https://github.com/ShimiG/alpha/blob/c/PROJECT_FAQ.md' },
            { path: 'README.md', sourceUrl: 'https://github.com/ShimiG/alpha/blob/c/README.md' },
          ],
        },
      ],
      portfolio: { repo: 'site', files: [{ path: 'docs/index.html' }] },
    }),
  );
  const corpus = path.join(tmp, 'corpus');
  await fs.mkdir(corpus);
  await fs.writeFile(path.join(corpus, 'approved.md'), '## Approved\nText.\n');
  await fs.writeFile(path.join(corpus, 'draft.md'), '## Draft\nNot yet.\n');
});
after(() => fs.rm(tmp, { recursive: true, force: true }));

test('normalize tags every document and enforces the approval gate', async () => {
  const unapproved = [];
  const docs = await normalize({
    sourcesDir: path.join(tmp, 'sources'),
    corpusDir: path.join(tmp, 'corpus'),
    projects: [{ id: 'alpha', name: 'Alpha', repo: 'alpha', aliases: [], include: [] }],
    approvedOverviews: ['approved.md'],
    onUnapproved: (f) => unapproved.push(f),
  });
  assert.deepEqual(
    docs.map((d) => `${d.projectId}:${d.type}:${d.sourcePath}`),
    [
      'alpha:faq:alpha/PROJECT_FAQ.md',
      'alpha:readme:alpha/README.md',
      'alpha:overview:site/docs/index.html#alpha',
      'general:overview:portfolio-rag/corpus/overview/approved.md',
    ],
  );
  assert.deepEqual(unapproved, ['draft.md']);
  assert.ok(!docs[1].markdown.includes('<!--'));
  for (const d of docs) {
    for (const key of ['projectId', 'projectName', 'type', 'sourcePath', 'sourceUrl', 'markdown']) {
      assert.ok(d[key], `${d.sourcePath} is missing ${key}`);
    }
  }
});

test('a portfolio article without a matching project stops the build', async () => {
  const src = path.join(tmp, 'sources-orphan');
  await fs.mkdir(path.join(src, '_portfolio', 'docs'), { recursive: true });
  await fs.writeFile(path.join(src, '_portfolio', 'docs', 'index.html'), ARTICLE);
  await fs.writeFile(
    path.join(src, 'manifest.json'),
    JSON.stringify({ projects: [], portfolio: { repo: 'site', files: [{ path: 'docs/index.html' }] } }),
  );
  await assert.rejects(
    normalize({ sourcesDir: src, corpusDir: path.join(tmp, 'none'), projects: [] }),
    /Portfolio article "alpha" has no matching project/,
  );
});
