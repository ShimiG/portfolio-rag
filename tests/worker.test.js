import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createUsageStore } from '../worker/src/usage-store.js';
import { handle } from '../worker/src/handler.js';

/** The part of Cloudflare's SQL interface the store uses, over Node's SQLite. */
function memorySql() {
  const db = new DatabaseSync(':memory:');
  return { exec: (query, ...params) => { const rows = db.prepare(query).all(...params); return { toArray: () => rows }; } };
}

const NOON = Date.parse('2026-12-26T12:00:00Z');
const limits = { perDay: 5, perMinute: 2 };

test('a visitor is limited per minute, others are not affected', () => {
  const store = createUsageStore(memorySql(), limits);
  assert.equal(store.admit('a', NOON), 'ok');
  assert.equal(store.admit('a', NOON + 1), 'ok');
  assert.equal(store.admit('a', NOON + 2), 'visitor-limit');
  assert.equal(store.admit('b', NOON + 2), 'ok');
  assert.equal(store.admit('a', NOON + 60_001), 'ok');
});

test('the daily limit is exact and resets at midnight UTC', () => {
  const store = createUsageStore(memorySql(), limits);
  const results = Array.from({ length: 7 }, (_, i) => store.admit(`v${i}`, NOON));
  assert.deepEqual(results, ['ok', 'ok', 'ok', 'ok', 'ok', 'daily-limit', 'daily-limit']);
  assert.equal(store.admit('v0', NOON + 12 * 3_600_000), 'ok');
});

test('the daily count survives a restart', () => {
  const sql = memorySql();
  for (let i = 0; i < 5; i++) createUsageStore(sql, limits).admit(`v${i}`, NOON);
  assert.equal(createUsageStore(sql, limits).admit('x', NOON), 'daily-limit');
});

const ORIGIN = 'https://shimig.github.io';
const env = { ALLOWED_ORIGIN: ORIGIN, SITE: `${ORIGIN}/portfolio-rag/` };
const KEY = 'a1b2c3d4e5f60718';
const passage = { projectId: 'music-manager', projectName: 'Music Manager', section: 'Status', sourceUrl: 'https://x', text: 'Released.' };

/** Sends one request to the handler with stand-ins for the site and the usage object. */
async function ask(body, { method = 'POST', origin = ORIGIN, path = '/ask', decision = 'ok', site = { [KEY]: passage }, record } = {}) {
  const calls = { admitted: [], recorded: [], fetched: [], pending: [] };
  const request = new Request(`https://worker.test${path}`, {
    method,
    headers: { ...(origin ? { origin } : {}), 'cf-connecting-ip': '192.0.2.1' },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  const response = await handle(request, env, {
    usage: {
      admit: async (v) => { calls.admitted.push(v); return decision; },
      record: record ?? (async (e) => { calls.recorded.push(e); }),
    },
    waitUntil: (p) => calls.pending.push(p),
    fetchFn: async (url) => {
      calls.fetched.push(String(url));
      const found = site[/([0-9a-f]+)\.json$/.exec(url)[1]];
      return found ? Response.json(found) : new Response('', { status: 404 });
    },
  });
  await Promise.all(calls.pending);
  const text = await response.text();
  return { code: response.status, headers: response.headers, json: text ? JSON.parse(text) : null, ...calls };
}

test('loads the passages from the site and records the question without its text', async () => {
  const r = await ask({ question: ' Is Music Manager deployed? ', passages: [KEY, KEY] });
  assert.equal(r.code, 200);
  assert.deepEqual(r.json, { status: 'no-model', sources: [{ key: KEY, projectName: 'Music Manager', section: 'Status', sourceUrl: 'https://x' }] });
  assert.deepEqual(r.fetched, [`${ORIGIN}/portfolio-rag/passages/${KEY}.json`]);
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
  const [{ ms, ...entry }] = r.recorded;
  assert.ok(ms >= 0);
  assert.deepEqual(entry, { outcome: 'no-model', projects: ['music-manager'] });
});

test('passages from an outdated page are reported, not guessed', async () => {
  const r = await ask({ question: 'Hi', passages: ['0000000000000000'] });
  assert.deepEqual([r.code, r.json.status], [200, 'no-passages']);
});

test('bad requests are refused before they count towards a limit', async () => {
  const good = { question: 'Hi', passages: [KEY] };
  const bad = [
    'not json', 'null', {}, { ...good, question: ' ' }, { ...good, question: 'x'.repeat(301) }, { ...good, question: 5 },
    { ...good, passages: [] }, { ...good, passages: 'x' }, { ...good, passages: ['../config.js'] }, { ...good, passages: [KEY + '/..'] },
    { ...good, passages: Array(6).fill(KEY) }, { ...good, padding: 'x'.repeat(5000) },
  ];
  for (const body of bad) {
    const r = await ask(body);
    assert.equal(r.code, 400, JSON.stringify(body).slice(0, 60));
    assert.equal(r.admitted.length + r.fetched.length, 0);
  }
});

test('other websites and other addresses are refused', async () => {
  const good = { question: 'Hi', passages: [KEY] };
  assert.equal((await ask(good, { origin: 'https://evil.example' })).code, 403);
  assert.equal((await ask(good, { origin: null })).code, 403);
  assert.equal((await ask(good, { path: '/' })).code, 404);
  assert.equal((await ask(null, { method: 'GET' })).code, 405);
});

test('a browser preflight is answered', async () => {
  const r = await ask(null, { method: 'OPTIONS' });
  assert.equal(r.code, 204);
  assert.equal(r.headers.get('access-control-allow-headers'), 'content-type');
});

test('a reached limit is reported and nothing is loaded', async () => {
  for (const decision of ['visitor-limit', 'daily-limit']) {
    const r = await ask({ question: 'Hi', passages: [KEY] }, { decision });
    assert.deepEqual([r.code, r.json.status, r.fetched.length], [429, decision, 0]);
  }
});

test('the reply is sent even when recording fails', async (t) => {
  t.mock.method(console, 'error', () => {});
  const r = await ask({ question: 'Hi', passages: [KEY] }, { record: async () => { throw new Error('full'); } });
  assert.equal(r.code, 200);
});
