import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assertPublishable, createIndex, withKeys, writePassages } from '../scripts/build-index.js';
import { encodeVectors, decodeVectors, INDEX_FORMAT } from '../src/index-format.js';
import { normalize } from '../src/embedder.js';

const rules = {
  projects: [{ id: 'alpha', name: 'Alpha', repo: 'alpha', aliases: [], include: ['README.md', 'docs/*.md'] }],
  portfolio: { repo: 'site', page: 'docs/index.html' },
  approvedOverviews: ['ai-workflow.md'],
};
const chunk = (over) => ({ id: 'x', projectId: 'alpha', projectName: 'Alpha', type: 'readme', section: 'S', sourcePath: 'alpha/README.md', sourceUrl: 'u', text: 'Plain text.', ...over });

test('allowed chunks pass the publish check', () => {
  assert.doesNotThrow(() =>
    assertPublishable(
      [
        chunk({}),
        chunk({ sourcePath: 'alpha/docs/a.md', type: 'doc' }),
        chunk({ sourcePath: 'site/docs/index.html#alpha', type: 'overview' }),
        chunk({ projectId: 'general', sourcePath: 'portfolio-rag/corpus/overview/ai-workflow.md', type: 'overview' }),
      ],
      rules,
    ),
  );
});

test('excluded paths, code and unapproved overviews never reach vectors.json', () => {
  for (const bad of [
    { sourcePath: 'alpha/src/index.js' },
    { sourcePath: 'alpha/.env' },
    { sourcePath: 'alpha/docs/history/chat.md' },
    { sourcePath: 'alpha/CLAUDE.md' },
    { sourcePath: 'alpha/ROADMAP.md' },
    { sourcePath: 'other/README.md' },
    { projectId: 'unknown' },
    { projectId: 'general', sourcePath: 'portfolio-rag/corpus/overview/draft.md' },
    { sourcePath: 'site/docs/index.html#alpha', type: 'readme' },
  ]) {
    assert.throws(() => assertPublishable([chunk(bad)], rules), undefined, JSON.stringify(bad));
  }
});

test('a chunk containing a credential stops the build without echoing it', () => {
  const token = `ghp_${'c'.repeat(36)}`;
  assert.throws(
    () => assertPublishable([chunk({ text: `key ${token}` })], rules),
    (err) => err.message.includes('GitHub token') && !err.message.includes(token),
  );
});

test('vectors survive encoding exactly', () => {
  const vs = [normalize(new Float32Array([1, 2, 3])), normalize(new Float32Array([-1, 0.5, 0.25]))];
  const flat = decodeVectors(encodeVectors(vs), 2, 3);
  assert.deepEqual(Array.from(flat), [...vs[0], ...vs[1]]);
  assert.throws(() => decodeVectors(encodeVectors(vs), 3, 3), /expected/);
});

test('the index records the model, version and chunking settings', () => {
  const model = { id: 'm', revision: 'r1', dimension: 3, pooling: 'cls', dtype: 'q8', queryPrefix: 'Q: ' };
  const c = { ...chunk({}), header: 'Alpha - S', tokens: 9 };
  const index = createIndex([c], [normalize(new Float32Array([1, 1, 1]))], model, { maxTokens: 320, overlap: 0.15 });
  for (const [k, v] of Object.entries({ model: 'm', modelVersion: 'r1', dimension: 3, chunkSize: 320, overlap: 0.15, count: 1, format: INDEX_FORMAT })) {
    assert.equal(index[k], v, k);
  }
  assert.ok(!Number.isNaN(Date.parse(index.builtAt)));
  // Build-only fields are not published.
  assert.deepEqual(Object.keys(index.chunks[0]), ['id', 'key', 'projectId', 'projectName', 'type', 'section', 'sourcePath', 'sourceUrl', 'text']);
  assert.throws(() => createIndex([c, c], [new Float32Array(3)], model, { maxTokens: 1, overlap: 0 }));
});

test('each passage gets a file named after its content', async () => {
  const dir = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'passages-')), 'passages');
  const [a, same, edited] = await withKeys([chunk({}), chunk({ id: 'moved' }), chunk({ text: 'New text.' })]);
  assert.match(a.key, /^[0-9a-f]{16}$/);
  assert.equal(a.key, same.key);
  assert.notEqual(a.key, edited.key);

  await writePassages([a], dir);
  await writePassages([edited], dir); // a rebuild leaves no old files behind
  assert.deepEqual(await fs.readdir(dir), [`${edited.key}.json`]);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, `${edited.key}.json`), 'utf8')), {
    projectId: 'alpha', projectName: 'Alpha', section: 'S', sourceUrl: 'u', text: 'New text.',
  });
});
