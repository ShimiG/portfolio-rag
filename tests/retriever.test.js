import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRetriever, assertCompatible, isNearDuplicate } from '../src/retriever.js';
import { encodeVectors } from '../src/index-format.js';
import { normalize } from '../src/embedder.js';

const model = { id: 'm', revision: 'r1', dimension: 2, pooling: 'cls', queryPrefix: 'Q: ' };
const projects = [
  { id: 'alpha', name: 'Alpha', aliases: ['alpha-app'] },
  { id: 'beta', name: 'Beta', aliases: [] },
];
const settings = { topK: 3, displayK: 2, threshold: 0.5, maxQuestionLength: 50, projectFocus: 'filter', focusBoost: 0.05 };

const at = (deg) => normalize(new Float32Array([Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]));
const chunk = (id, projectId, section, text) => ({ id, projectId, projectName: projectId, type: 'faq', section, sourcePath: `${projectId}/x.md`, sourceUrl: 'u', text });

function makeIndex(entries, overrides = {}) {
  return {
    model: 'm', modelVersion: 'r1', dimension: 2, pooling: 'cls', queryPrefix: 'Q: ',
    count: entries.length,
    chunks: entries.map((e) => e.chunk),
    vectors: encodeVectors(entries.map((e) => e.vector)),
    ...overrides,
  };
}

// The fake embedder maps a question to an angle written in it: "q:10" -> 10 degrees.
const embedder = { model, embedQuery: async (q) => at(Number(/q:(-?\d+)/.exec(q)[1])) };

const entries = [
  { chunk: chunk('a1', 'alpha', 'Status', 'Alpha is released as version 1. It runs on Windows, macOS and Linux desktops.'), vector: at(0) },
  { chunk: chunk('a2', 'alpha', 'Status', 'It runs on Windows, macOS and Linux desktops. Downloads are on the releases page.'), vector: at(5) },
  { chunk: chunk('b1', 'beta', 'Status', 'Beta is not deployed.'), vector: at(2) },
  { chunk: chunk('g1', 'general', 'How I work with AI', 'I direct the work.'), vector: at(30) },
  { chunk: chunk('b2', 'beta', 'Overview', 'Beta is a tool.'), vector: at(90) },
];

test('rejects an index built with a different model, version, dimension or pooling', () => {
  for (const bad of [{ model: 'other' }, { modelVersion: 'r0' }, { dimension: 3 }, { pooling: 'mean' }, { queryPrefix: '' }]) {
    assert.throws(() => assertCompatible(makeIndex(entries, bad), model), /does not match the configured model/, JSON.stringify(bad));
    assert.throws(() => createRetriever({ index: makeIndex(entries, bad), embedder, projects, settings }));
  }
  assert.doesNotThrow(() => assertCompatible(makeIndex(entries), model));
});

test('returns the top k by similarity and collapses near-duplicates', async () => {
  const r = createRetriever({ index: makeIndex(entries), embedder, projects, settings });
  const out = await r.retrieve('q:0');
  assert.equal(out.status, 'ok');
  // a2 repeats a1's overlap, so it is collapsed; the next distinct chunks follow.
  assert.deepEqual(out.results.map((x) => x.chunk.id), ['a1', 'b1', 'g1']);
});

test('reports not-found when the best score is below the threshold', async () => {
  const r = createRetriever({ index: makeIndex(entries.slice(0, 3)), embedder, projects, settings });
  const out = await r.retrieve('q:-90'); // orthogonal-to-opposite of every chunk
  assert.equal(out.status, 'not-found');
});

test('project focus keeps the named project and general chunks only', async () => {
  const r = createRetriever({ index: makeIndex(entries), embedder, projects, settings });
  const out = await r.retrieve('Is Beta deployed? q:0');
  assert.deepEqual(out.focus, ['beta']);
  assert.deepEqual(out.results.map((x) => x.chunk.id), ['b1', 'g1', 'b2']);
});

test('project focus can boost instead of filter, or be switched off', async () => {
  const boost = createRetriever({ index: makeIndex(entries), embedder, projects, settings: { ...settings, projectFocus: 'boost', focusBoost: 0.5 } });
  assert.equal((await boost.retrieve('Beta q:0')).results[0].chunk.id, 'b1');
  const none = createRetriever({ index: makeIndex(entries), embedder, projects, settings: { ...settings, projectFocus: 'none' } });
  assert.equal((await none.retrieve('Beta q:0')).results[0].chunk.id, 'a1');
});

test('rejects empty and over-long questions without embedding them', async () => {
  let calls = 0;
  const counting = { model, embedQuery: async (q) => (calls++, embedder.embedQuery(q)) };
  const r = createRetriever({ index: makeIndex(entries), embedder: counting, projects, settings });
  assert.equal((await r.retrieve('   ')).status, 'empty');
  assert.equal((await r.retrieve(`${'x'.repeat(60)} q:0`)).status, 'too-long');
  assert.equal(calls, 0);
});

test('near-duplicate check needs same project, same section and shared text', () => {
  const a = entries[0].chunk;
  assert.ok(isNearDuplicate(a, entries[1].chunk));
  assert.ok(!isNearDuplicate(a, { ...entries[1].chunk, section: 'Other' }));
  assert.ok(!isNearDuplicate(a, entries[2].chunk));
});

test('a follow-up question keeps the project the visitor named before', async () => {
  const asked = [];
  const spy = { model, embedQuery: async (q) => { asked.push(q); return at(0); } };
  const r = createRetriever({ index: makeIndex(entries), embedder: spy, projects, settings });
  const previous = ['Is Alpha deployed?', 'Is Beta deployed?'];

  assert.deepEqual((await r.retrieve('Does it use MCP?', { previous })).focus, ['beta']);
  assert.equal(asked[0], 'Beta: Does it use MCP?');
  // A project named now wins, and a question that refers to nothing has no focus.
  assert.deepEqual((await r.retrieve('And Alpha, does it?', { previous })).focus, ['alpha']);
  assert.deepEqual((await r.retrieve('What did Shimi study?', { previous })).focus, []);
  // The visitor named no project, but the answer was about one.
  assert.deepEqual((await r.retrieve('What is the project?', { previous: ['Detail one of them'], about: [['alpha']] })).focus, ['alpha']);
  assert.deepEqual((await r.retrieve('Does it use MCP?')).focus, []);
});

test('the topic nudges sections that fit it, in proportion to its probability', async () => {
  const topics = [{ id: 'about', sections: ['Overview'] }, { id: 'other', sections: [] }];
  const search = async (probability, topicBoost) => {
    const topicModel = { classify: async () => [{ topic: 'about', probability }, { topic: 'other', probability: 1 - probability }] };
    return createRetriever({ index: makeIndex(entries), embedder, projects, settings: { ...settings, topicBoost }, topicModel, topics }).retrieve('q:50');
  };
  // At 50 degrees g1 (30) is closer than b2 (90), the only Overview.
  const plain = await search(0.9, 0);
  assert.equal(plain.results[0].chunk.id, 'g1');
  assert.equal(plain.topic, 'about');
  const nudged = await search(0.9, 0.3);
  assert.equal(nudged.results[0].chunk.id, 'b2');
  // The threshold judges similarity, so the nudge must not change the score.
  assert.ok(Math.abs(nudged.results[0].score - Math.cos((40 * Math.PI) / 180)) < 1e-6);
  assert.equal((await search(0.1, 0.3)).results[0].chunk.id, 'g1');
});

test('without a topic model the topic is unknown', async () => {
  const r = createRetriever({ index: makeIndex(entries), embedder, projects, settings });
  assert.equal((await r.retrieve('q:0')).topic, null);
});
