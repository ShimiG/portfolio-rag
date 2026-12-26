import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { problems, withOutcomes } from '../eval/run-answers.js';
import { OUTCOMES } from '../worker/src/prompt.js';

const status = { key: 'a', projectId: 'alpha', section: 'Status', sourcePath: 'alpha/README.md' };
const other = { key: 'b', projectId: 'alpha', section: 'Other', sourcePath: 'alpha/README.md' };
const q = withOutcomes({ id: 'x', question: '?', expected: [{ projectId: 'alpha', section: 'Status' }] });
const reply = (outcome, ...keys) => ({ status: 'answer', outcome, sources: keys.map((key) => ({ key })) });

test('a factual answer must cite an expected passage', () => {
  assert.deepEqual(problems(q, reply('answered', 'a'), [status, other]), []);
  assert.match(problems(q, reply('answered', 'b'), [status, other])[0], /cites none/);
  assert.match(problems(q, reply('not-covered'), [status, other])[0], /outcome not-covered/);
  assert.match(problems(q, { status: 'model-failed' }, [status])[0], /model-failed/);
});

test('when the search missed, not covered is the honest reply', () => {
  assert.deepEqual(problems(q, reply('not-covered'), [other]), []);
  assert.match(problems(q, reply('answered', 'b'), [other])[0], /not found by the search/);
});

test('questions without known passages are judged by outcome only', () => {
  const hello = { id: 'hello', question: 'Hi', outcomes: ['chat'] };
  assert.deepEqual(problems(hello, reply('chat'), [other]), []);
  assert.equal(problems(hello, reply('off-topic'), [other]).length, 1);
});

test('every question has a unique id and known outcomes', () => {
  const read = (f) => JSON.parse(fs.readFileSync(new URL(`../eval/${f}`, import.meta.url), 'utf8')).questions;
  const all = [...read('questions.json'), ...read('answer-questions.json')].map(withOutcomes);
  assert.equal(new Set(all.map((x) => x.id)).size, all.length);
  for (const x of all) {
    assert.ok(x.question.length <= 300 && x.outcomes.length > 0);
    for (const o of x.outcomes) assert.ok(OUTCOMES.includes(o), `${x.id}: ${o}`);
  }
});
