import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { matches, judge, summarize, bestThreshold } from '../eval/run-eval.js';
import { PROJECTS } from '../config.js';

const chunk = { projectId: 'music-manager', type: 'faq', section: 'Status > Releases', sourcePath: 'music-manager/PROJECT_FAQ.md' };

test('targets match by project, section (and its subsections), type and path', () => {
  assert.ok(matches(chunk, { projectId: 'music-manager', section: 'Status' }));
  assert.ok(matches(chunk, { projectId: 'music-manager', section: 'Status > Releases' }));
  assert.ok(!matches(chunk, { projectId: 'music-manager', section: 'Stat' }));
  assert.ok(!matches(chunk, { projectId: 'job-agents', section: 'Status' }));
  assert.ok(matches(chunk, { type: 'faq' }));
  assert.ok(matches(chunk, { sourcePathPrefix: 'music-manager/' }));
});

test('judge finds the rank of the first expected chunk', () => {
  const results = [{ chunk: { ...chunk, projectId: 'x' }, score: 0.9 }, { chunk, score: 0.8 }];
  assert.deepEqual(judge({ expected: [{ projectId: 'music-manager' }] }, results), { rank: 2, best: 0.9 });
  assert.equal(judge({ expected: [{ projectId: 'none' }] }, results).rank, null);
  assert.equal(judge({ expected: [] }, []).best, -1);
});

test('summary computes recall@k, MRR and threshold errors', () => {
  const results = [
    { question: { expected: [{}] }, rank: 1, best: 0.8 },
    { question: { expected: [{}] }, rank: 4, best: 0.6 },
    { question: { expected: [{}] }, rank: null, best: 0.4 },
    { question: { expected: [] }, rank: null, best: 0.55 },
  ];
  const s = summarize(results, 0.5);
  assert.equal(s.recall[1], 1 / 3);
  assert.equal(s.recall[5], 2 / 3);
  assert.ok(Math.abs(s.mrr - (1 + 0.25) / 3) < 1e-9);
  assert.equal(s.falseNotFound.length, 1);
  assert.equal(s.falseMatch.length, 1);
  assert.equal(bestThreshold(results).errors, 1);
});

test('the question file covers the three standard questions for every project', () => {
  const { questions } = JSON.parse(fs.readFileSync(new URL('../eval/questions.json', import.meta.url), 'utf8'));
  const ids = new Set(questions.map((q) => q.id));
  assert.equal(ids.size, questions.length);
  for (const p of PROJECTS) {
    for (const suffix of ['mcp', 'deployed', 'ai-built']) assert.ok(ids.has(`${p.id}-${suffix}`), `${p.id}-${suffix}`);
  }
  assert.ok(questions.filter((q) => q.expected.length === 0 && !q.pending).length >= 3, 'needs unanswerable questions');
});
