import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEmbedder, normalize } from '../src/embedder.js';

const model = { id: 'test/model', revision: 'abc', dimension: 3, pooling: 'cls', dtype: 'q8', queryPrefix: 'Q: ', passagePrefix: 'P: ' };

/** Stand-in for transformers.js: records calls, returns unnormalized vectors. */
function fakePipeline(calls, dim = 3) {
  return async (task, id, options) => {
    calls.push({ task, id, options });
    return async (texts, opts) => {
      calls.push({ texts, opts });
      const data = new Float32Array(texts.length * dim);
      texts.forEach((t, i) => data.set([t.length, 1, 2].slice(0, dim), i * dim));
      return { data, dims: [texts.length, dim] };
    };
  };
}

const length = (v) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));

test('normalize scales vectors to length 1', () => {
  const v = normalize(new Float32Array([3, 4]));
  assert.ok(Math.abs(v[0] - 0.6) < 1e-6 && Math.abs(v[1] - 0.8) < 1e-6);
  assert.throws(() => normalize(new Float32Array([0, 0])));
});

test('loads the pinned model revision with the configured pooling', async () => {
  const calls = [];
  const e = await createEmbedder(fakePipeline(calls), model);
  await e.embedQuery('hi');
  assert.deepEqual(calls[0], { task: 'feature-extraction', id: 'test/model', options: { revision: 'abc', dtype: 'q8' } });
  assert.deepEqual(calls[1].opts, { pooling: 'cls', normalize: true });
});

test('applies query and passage prefixes and returns unit vectors', async () => {
  const calls = [];
  const e = await createEmbedder(fakePipeline(calls), model);
  const q = await e.embedQuery('hi');
  const ps = await e.embedPassages(['a', 'bb']);
  assert.deepEqual(calls[1].texts, ['Q: hi']);
  assert.deepEqual(calls[2].texts, ['P: a', 'P: bb']);
  for (const v of [q, ...ps]) assert.ok(Math.abs(length(v) - 1) < 1e-6);
});

test('embeds in batches and keeps order', async () => {
  const calls = [];
  const e = await createEmbedder(fakePipeline(calls), { ...model, passagePrefix: '' });
  const texts = Array.from({ length: 40 }, (_, i) => 'x'.repeat(i + 1));
  const vs = await e.embedPassages(texts);
  assert.equal(vs.length, 40);
  assert.equal(calls.length - 1, 3); // 16 + 16 + 8
  const raw = normalize(new Float32Array([40, 1, 2]));
  assert.ok(vs[39].every((x, i) => Math.abs(x - raw[i]) < 1e-6));
});

test('fails loudly when the model returns a different dimension', async () => {
  const e = await createEmbedder(fakePipeline([], 4), model);
  await assert.rejects(e.embedQuery('hi'), /4 dimensions, config says 3/);
});
