import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createProjectMasker, createTopicModel, softmax } from '../src/topic-model.js';
import { crossValidate, predict, train } from '../scripts/train-topics.js';
import { encodeVectors } from '../src/index-format.js';
import { PROJECTS, TOPICS } from '../config.js';

const read = (file) => JSON.parse(fs.readFileSync(new URL(`../topics/${file}`, import.meta.url), 'utf8'));
const { topics } = read('examples.json');
const { sets } = read('test-questions.json');

test('project names are masked, also aliases and names inside a sentence', () => {
  const mask = createProjectMasker(PROJECTS);
  assert.equal(mask('Is Is It Real? deployed?'), 'Is the project deployed?');
  assert.equal(mask('What does the LinkedIn post pipeline cost?'), 'What does the project cost?');
  assert.equal(mask('is music-manager done'), 'is the project done');
  assert.equal(mask('What is Shimi good at?'), 'What is Shimi good at?');
});

test('softmax gives probabilities, also for large scores', () => {
  const p = softmax([1000, 1000, 0]);
  assert.ok(Math.abs(p[0] - 0.5) < 1e-9);
  assert.ok(Math.abs(p.reduce((a, b) => a + b) - 1) < 1e-9);
});

// Three groups of points around three directions.
const points = [[1, 0], [0, 1], [-1, -1]].flatMap(([x, y], label) =>
  Array.from({ length: 10 }, (_, i) => ({ label, vector: Float32Array.from([x + 0.03 * i, y - 0.03 * i]) })),
);

test('training learns to separate simple groups, and gives the same model every time', () => {
  const weights = train(points, 3);
  for (const { vector, label } of points) assert.equal(predict(weights, 3, vector).label, label);
  assert.equal(predict(weights, 3, Float32Array.from([0.9, -0.1])).label, 0);
  assert.deepEqual(train(points, 3), weights);
  assert.equal(crossValidate(points, 3), 1);
});

test('the trained model is used with the embedder it was trained with, and no other', async () => {
  const model = { id: 'm', revision: 'r', dimension: 2 };
  const weights = train(points, 3);
  const rows = [0, 1, 2].map((t) => Float32Array.from(weights.subarray(t * 3, t * 3 + 3)));
  const trained = { model: 'm', modelVersion: 'r', dimension: 2, topics: ['a', 'b', 'c'], weights: encodeVectors(rows) };
  const asked = [];
  const embedder = { model, embedQuery: async (q) => { asked.push(q); return Float32Array.from([0, 1]); } };

  const ranking = await createTopicModel({ trained, embedder, projects: PROJECTS }).classify('Is Music Manager live?');
  assert.equal(ranking[0].topic, 'b');
  assert.equal(ranking.length, 3);
  assert.deepEqual(asked, ['Is the project live?']);
  assert.throws(() => createTopicModel({ trained: { ...trained, modelVersion: 'old' }, embedder, projects: PROJECTS }), /different embedding model/);
});

test('no test question is used for training, and every topic has examples and tests', () => {
  const mask = createProjectMasker(PROJECTS);
  // Same words after masking counts as the same question.
  const same = (q) => mask(q).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const examples = topics.flatMap((t) => t.examples.map(same));
  assert.equal(new Set(examples).size, examples.length, 'an example appears twice');
  const tests = sets.flatMap((s) => s.questions);
  for (const { question } of tests) assert.ok(!examples.includes(same(question)), `"${question}" is a test question and an example`);

  const ids = topics.map((t) => t.id);
  for (const { topic } of tests) assert.ok(topic === null || ids.includes(topic), `unknown topic ${topic}`);
  for (const { id, examples: own } of topics) {
    assert.ok(own.length >= 20, `${id} has too few examples`);
    assert.ok(tests.some((t) => t.topic === id), `${id} is not tested`);
  }
});

test('the configured topics are the trained ones, in the same order', () => {
  assert.deepEqual(TOPICS.map(({ id, name }) => ({ id, name })), topics.map(({ id, name }) => ({ id, name })));
});
