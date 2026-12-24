import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreAll, topK } from '../src/similarity.js';
import { normalize } from '../src/embedder.js';

const close = (a, b) => Math.abs(a - b) < 1e-6;

test('known unit vectors give known cosine scores', () => {
  const vectors = new Float32Array([1, 0, 0, 1, Math.SQRT1_2, Math.SQRT1_2, -1, 0]);
  const scores = scoreAll(new Float32Array([1, 0]), vectors, 2);
  assert.deepEqual(Array.from(scores).map((s) => Number(s.toFixed(6))), [1, 0, Number(Math.SQRT1_2.toFixed(6)), -1]);
});

test('scores of normalized vectors equal cosine similarity', () => {
  const a = [3, 4, 0];
  const b = [4, 3, 5];
  const cosine = (3 * 4 + 4 * 3) / (5 * Math.sqrt(50));
  const [s] = scoreAll(normalize(new Float32Array(a)), normalize(new Float32Array(b)), 3);
  assert.ok(close(s, cosine));
});

test('topK returns the best indices first and breaks ties by position', () => {
  assert.deepEqual(topK(new Float32Array([0.1, 0.9, 0.5, 0.9]), 3), [1, 3, 2]);
  assert.deepEqual(topK(new Float32Array([0.2]), 5), [0]);
});

test('a query of the wrong dimension is rejected', () => {
  assert.throws(() => scoreAll(new Float32Array(3), new Float32Array(4), 2), /3 values, index has 2/);
});
