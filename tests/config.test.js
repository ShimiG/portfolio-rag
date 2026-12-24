import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, CHUNKING, RETRIEVAL, PROJECTS, PORTFOLIO, ALLOWED_EXTENSIONS } from '../config.js';

test('model settings are complete', () => {
  assert.equal(typeof MODEL.id, 'string');
  assert.equal(typeof MODEL.revision, 'string');
  assert.ok(Number.isInteger(MODEL.dimension) && MODEL.dimension > 0);
  assert.ok(Number.isInteger(MODEL.maxInputTokens) && MODEL.maxInputTokens > 0);
});

test('chunk size stays below the model input limit', () => {
  assert.ok(CHUNKING.maxTokens < MODEL.maxInputTokens);
  assert.ok(CHUNKING.overlap >= 0.1 && CHUNKING.overlap <= 0.2);
});

test('retrieval settings are consistent', () => {
  assert.ok(RETRIEVAL.displayK <= RETRIEVAL.topK);
  assert.ok(RETRIEVAL.threshold > 0 && RETRIEVAL.threshold < 1);
  assert.ok(RETRIEVAL.maxQuestionLength > 0);
});

test('every project has a unique id, a name and an include list', () => {
  const ids = PROJECTS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of PROJECTS) {
    assert.match(p.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(p.name.length > 0);
    assert.ok(Array.isArray(p.include) && p.include.length > 0);
    assert.ok(p.repo === null || typeof p.repo === 'string');
    assert.ok(p.aliases.every((a) => a === a.toLowerCase()), `${p.id} aliases must be lower case`);
  }
});

test('no alias points at two projects', () => {
  const seen = new Map();
  for (const p of PROJECTS) {
    for (const a of p.aliases) {
      assert.ok(!seen.has(a), `alias "${a}" used by ${seen.get(a)} and ${p.id}`);
      seen.set(a, p.id);
    }
  }
});

test('include lists only name allowed file types', () => {
  for (const p of PROJECTS) {
    for (const glob of p.include) {
      assert.ok(ALLOWED_EXTENSIONS.some((ext) => glob.endsWith(ext)), `${p.id}: ${glob}`);
    }
  }
  assert.ok(PORTFOLIO.page.endsWith('.html'));
});
